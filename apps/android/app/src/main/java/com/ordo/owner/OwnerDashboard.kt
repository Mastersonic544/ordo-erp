package com.ordo.owner

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val ChartPrimary = Color(0xff087e6c)
private val ChartTrack = Color(0xffedf3f2)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun OwnerDashboard(
    summary: DailySummary?,
    business: Business,
    stores: List<Pair<String, String>>,
    today: LocalDate,
    selected: LocalDate,
    monthly: Boolean,
    setDate: (LocalDate?) -> Unit,
    setMonthly: (Boolean) -> Unit
) {
    val french = LocalFrench.current
    val amount: (Long) -> String = { business.money(it, french) }
    val metrics = listOf(
        "Sales total" to summary?.gross?.let(amount),
        "Cash collected" to summary?.collected?.let(amount),
        "Gross profit" to summary?.profit?.let(amount),
        "Receipts" to summary?.sales?.toString()
    )
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(localize("Overview"), fontSize=29.sp, fontWeight=FontWeight.Bold)
        var chooseDate by remember { mutableStateOf(false) }
        val locale=if(french) Locale.FRANCE else Locale.US
        val formatDate=DateTimeFormatter.ofPattern(if(monthly)"LLLL yyyy" else "d MMM yyyy",locale)
        Text(selected.format(formatDate),style=MaterialTheme.typography.bodyMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(!monthly, { setMonthly(false) }, { Text(localize("Daily")) })
            FilterChip(monthly, { setMonthly(true) }, { Text(localize("Monthly")) })
        }
        if(!monthly) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(selected==today, { setDate(null) }, { Text(localize("Today")) })
            FilterChip(selected==today.minusDays(1), { setDate(today.minusDays(1)) }, { Text(localize("Yesterday")) })
        }
        if(chooseDate){
            val state=rememberDatePickerState(initialSelectedDateMillis=selected.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
                selectableDates=object:SelectableDates{
                    override fun isSelectableDate(utcTimeMillis:Long):Boolean =
                        Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneOffset.UTC).toLocalDate()<=today
                })
            DatePickerDialog(onDismissRequest={chooseDate=false},confirmButton={
                TextButton(onClick={
                    state.selectedDateMillis?.let { setDate(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
                    chooseDate=false
                }){Text(localize("Select"))}
            },dismissButton={TextButton(onClick={chooseDate=false}){Text(localize("Cancel"))}}){
                DatePicker(state)
            }
        }
        BoxWithConstraints {
            val columns=if(maxWidth>=660.dp) 4 else 2
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                metrics.chunked(columns).forEach { group ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        group.forEach { (label, value) ->
                            DashboardCard(Modifier.weight(1f)) {
                                Text(localize(label), fontSize=13.sp)
                                Text(value ?: "—", fontWeight=FontWeight.Bold, fontSize=19.sp)
                                if(label=="Gross profit"&&summary!=null&&summary.missingCostReceipts>0)
                                    Text(summary.missingCostReceipts.toString()+" "+localize(if(summary.missingCostReceipts==1)"receipt missing costs" else "receipts missing costs"),
                                        style=MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
        }
        BoxWithConstraints {
            val bars: @Composable (Modifier) -> Unit = { modifier ->
                DashboardCard(modifier) {
                    Text(localize("Sales by store"), fontWeight=FontWeight.Bold)
                    if(summary==null) Text(localize("Sales totals are unavailable."))
                    else {
                        val names=stores.toMap()
                        val entries=(names.keys+summary.salesByStore.keys).distinct().map { key ->
                            (names[key] ?: key) to (summary.salesByStore[key] ?: 0L)
                        }.sortedByDescending { it.second }
                        val max=entries.maxOfOrNull { it.second } ?: 0L
                        entries.forEach { (name,total) ->
                            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                                Text(name,Modifier.weight(1f),fontSize=13.sp)
                                Text(amount(total),fontSize=13.sp,fontWeight=FontWeight.SemiBold)
                            }
                            Box(Modifier.fillMaxWidth().height(10.dp).background(ChartTrack,RoundedCornerShape(4.dp))) {
                                if(max>0&&total>0) Box(Modifier.fillMaxWidth(total.toFloat()/max).fillMaxHeight()
                                    .background(ChartPrimary,RoundedCornerShape(4.dp)))
                            }
                        }
                    }
                }
            }
            val purchases: @Composable (Modifier) -> Unit = { modifier ->
                DashboardCard(modifier) {
                    Text(localize(if(monthly)"Purchases by day" else "Purchases by hour"), fontWeight=FontWeight.Bold)
                    OutlinedButton(onClick={chooseDate=true}){Text(localize(if(monthly)"Sales month" else "Choose date"))}
                    val counts=summary?.purchases
                    val peak=counts?.maxOrNull() ?: 0
                    if(counts==null)Text(localize("Sales totals are unavailable."))
                    else if(peak==0)Text(localize(if(monthly)"No purchases for this month." else "No purchases for this date."))
                    else {
                        val label: (Int) -> String = { if(monthly)(it+1).toString() else it.toString().padStart(2,'0')+":00" }
                        Text(localize(if(monthly)"Busiest day" else "Busiest hour")+": "+label(counts.indexOf(peak))+" · "+peak+" "+localize(if(peak==1)"Receipt" else "Receipts").lowercase(),fontSize=12.sp)
                        Row(Modifier.fillMaxWidth().height(98.dp).background(ChartTrack),
                            horizontalArrangement=Arrangement.spacedBy(2.dp),verticalAlignment=Alignment.Bottom) {
                            counts.forEachIndexed { hour,count ->
                                val description=label(hour)+": "+count+" "+localize(if(count==1)"Receipt" else "Receipts").lowercase()
                                Box(Modifier.weight(1f).height((98f*count/peak).dp)
                                    .background(ChartPrimary,RoundedCornerShape(topStart=3.dp,topEnd=3.dp))
                                    .semantics { contentDescription=description })
                            }
                        }
                        Row(Modifier.fillMaxWidth()) {
                            (if(monthly) 0..25 step 5 else 0..20 step 4).forEach { Text(label(it),Modifier.weight(1f),fontSize=10.sp) }
                        }
                    }
                }
            }
            if(maxWidth>=660.dp) Row(horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                bars(Modifier.weight(1f));purchases(Modifier.weight(1f))
            } else Column(verticalArrangement=Arrangement.spacedBy(12.dp)) {
                bars(Modifier.fillMaxWidth());purchases(Modifier.fillMaxWidth())
            }
        }
    }
}

@Composable
private fun DashboardCard(modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    OutlinedCard(modifier=modifier,shape=RoundedCornerShape(14.dp),
        colors=CardDefaults.outlinedCardColors(containerColor=Color.White)) {
        Column(Modifier.fillMaxWidth().padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp),content=content)
    }
}

