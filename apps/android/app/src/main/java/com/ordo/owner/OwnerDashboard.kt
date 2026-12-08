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
private val ChartPalette = listOf(ChartPrimary, Color(0xff4055a0), Color(0xffb46017), Color(0xff9e3f71), Color(0xff486635), Color(0xff3a667f))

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
    setMonthly: (Boolean) -> Unit,
    selectedStore: String? = null
) {
    val french = LocalFrench.current
    val amount: (Long) -> String = { business.money(it, french) }
    val names=stores.toMap()
    val colors=stores.mapIndexed { index, entry ->
        entry.first to (ChartPalette.getOrNull(index) ?: Color.hsl((index*137.508f)%360,0.54f,0.36f))
    }.toMap()
    val metrics = listOf(
        "Sales total" to summary?.gross?.let(amount),
        "Cash collected" to summary?.collected?.let(amount),
        "Gross profit" to summary?.profit?.let(amount),
        "Receipts" to summary?.sales?.toString()
    )
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(selectedStore?.let(names::get) ?: localize("Overview"), fontSize=29.sp, fontWeight=FontWeight.Bold)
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
                    Text(localize(if(selectedStore==null)"Sales by store" else "Store sales"), fontWeight=FontWeight.Bold)
                    if(summary==null) Text(localize("Sales totals are unavailable."))
                    else {
                        val keys=(names.keys+summary.salesByStore.keys).filter { selectedStore==null||it==selectedStore }
                        val entries=keys.map { key -> key to (summary.salesByStore[key] ?: 0L) }.sortedByDescending { it.second }
                        val max=entries.maxOfOrNull { it.second } ?: 0L
                        entries.forEach { (key,total) ->
                            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween) {
                                Text(names[key]?:key,Modifier.weight(1f),fontSize=13.sp)
                                Text(amount(total),fontSize=13.sp,fontWeight=FontWeight.SemiBold)
                            }
                            Box(Modifier.fillMaxWidth().height(10.dp).background(ChartTrack,RoundedCornerShape(4.dp))) {
                                if(max>0&&total>0) Box(Modifier.fillMaxWidth(total.toFloat()/max).fillMaxHeight()
                                    .background(colors[key]?:ChartPrimary,RoundedCornerShape(4.dp)))
                            }
                        }
                    }
                }
            }
            val purchases: @Composable (Modifier) -> Unit = { modifier ->
                DashboardCard(modifier) {
                    Text(localize(if(monthly)"Purchases by day" else "Purchases by hour"), fontWeight=FontWeight.Bold)
                    OutlinedButton(onClick={chooseDate=true}){Text(localize(if(monthly)"Sales month" else "Choose date"))}
                    val bins=summary?.salesByPeriod
                    val totals=bins?.map { it.values.sum() }
                    val peak=totals?.maxOrNull() ?: 0L
                    if(bins==null||totals==null)Text(localize("Sales totals are unavailable."))
                    else if(peak==0L)Text(localize(if(monthly)"No purchases for this month." else "No purchases for this date."))
                    else {
                        val label: (Int) -> String = { if(monthly)(it+1).toString() else it.toString().padStart(2,'0')+":00" }
                        Text(localize(if(monthly)"Top sales day" else "Top sales hour")+": "+label(totals.indexOf(peak))+" · "+amount(peak),fontSize=12.sp)
                        Row(Modifier.fillMaxWidth().height(98.dp).background(ChartTrack),
                            horizontalArrangement=Arrangement.spacedBy(2.dp),verticalAlignment=Alignment.Bottom) {
                            bins.forEachIndexed { hour,byStore ->
                                val segments=names.keys.filter(byStore::containsKey)
                                val description=listOf(label(hour),amount(totals[hour]))+segments.map { (names[it]?:it)+": "+amount(byStore.getValue(it)) }
                                Column(Modifier.weight(1f).height((98f*totals[hour]/peak).dp)
                                    .semantics { contentDescription=description.joinToString(" · ") },verticalArrangement=Arrangement.Bottom) {
                                    segments.asReversed().forEach { key ->
                                        Box(Modifier.fillMaxWidth().height((98f*byStore.getValue(key)/peak).dp).background(colors[key]?:ChartPrimary))
                                    }
                                }
                            }
                        }
                        Row(Modifier.fillMaxWidth()) {
                            (if(monthly) 0..25 step 5 else 0..20 step 4).forEach { Text(label(it),Modifier.weight(1f),fontSize=10.sp) }
                        }
                        if(selectedStore==null) stores.forEach { (key,name) ->
                            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(5.dp)){
                                Box(Modifier.size(8.dp).background(colors[key]?:ChartPrimary))
                                Text(name,fontSize=11.sp)
                            }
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

