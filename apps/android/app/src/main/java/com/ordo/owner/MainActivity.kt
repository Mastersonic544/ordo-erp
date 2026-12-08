package com.ordo.owner

import android.Manifest
import android.os.Build
import android.content.Context
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.MemoryCacheSettings
import com.google.firebase.firestore.MetadataChanges
import com.google.firebase.firestore.Query
import kotlinx.coroutines.delay
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.util.UUID

private val Ink=Color(0xff111715)
private val Muted=Color(0xff58645f)
private val Action=Color(0xff087a64)
private val Line=Color(0xffdce3e0)
private val Warning=Color(0xff875400)
private val Canvas=Color(0xfff6f8f7)
private val Danger=Color(0xffb42318)
private val Shape=RoundedCornerShape(7.dp)
private val Nav=listOf(
    Triple("home","Overview",R.drawable.ic_home),
    Triple("sales","Sales",R.drawable.ic_sales),
    Triple("stock","Stock",R.drawable.ic_stock),
    Triple("stores","Stores",R.drawable.ic_stores),
    Triple("more","Settings",R.drawable.ic_more)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val (auth, db) = appFirebase(this)
        setContent {
            MaterialTheme(colorScheme=lightColorScheme(primary=Action,background=Canvas,surface=Color.White,
                onSurface=Ink,onBackground=Ink,outline=Line,error=Danger,secondaryContainer=Color(0xffe8f5ef))) {
                Surface(Modifier.fillMaxSize()) {
                    val preferences=getSharedPreferences("ordo-language",MODE_PRIVATE)
                    var french by remember { mutableStateOf(preferences.getBoolean("french",false)) }
                    CompositionLocalProvider(LocalFrench provides french) {
                        Workspace(auth,db){ next ->
                            preferences.edit().putBoolean("french",next).apply()
                            french=next
                        }
                    }
                }
            }
        }
    }
}

internal fun appFirebase(context: Context): Pair<FirebaseAuth, FirebaseFirestore> {
    val existing = FirebaseApp.getApps(context).firstOrNull{it.name=="local-demo"}
    val app = existing ?: FirebaseApp.initializeApp(context,
        FirebaseOptions.Builder().setProjectId("demo-ordo").setApplicationId("1:123:android:ordo").setApiKey("demo-ordo").build(),"local-demo")
    val auth = FirebaseAuth.getInstance(app)
    val db = FirebaseFirestore.getInstance(app)
    if (existing == null) {
        // Physical development devices use adb reverse to reach the laptop's loopback services.
        val host = if (Build.FINGERPRINT.startsWith("generic") || Build.FINGERPRINT.contains("emulator") ||
            Build.PRODUCT.startsWith("sdk_gphone")) "10.0.2.2" else "127.0.0.1"
        auth.useEmulator(host,9099)
        db.firestoreSettings = com.google.firebase.firestore.FirebaseFirestoreSettings.Builder()
            .setLocalCacheSettings(MemoryCacheSettings.newBuilder().build()).build()
        db.useEmulator(host,if(host=="10.0.2.2") 18080 else 8080)
    }
    return auth to db
}

private class Task {
    var busy by mutableStateOf(false)
    var error by mutableStateOf("")
    suspend fun run(action:suspend ()->Unit) {
        if(busy)return
        busy=true
        error=""
        try { action() }
        catch(e: kotlinx.coroutines.CancellationException) { throw e }
        catch(_: FirebaseNetworkException) { error="Can't reach ORDO on the laptop. Connect this phone over USB with USB debugging and check the laptop is running ORDO." }
        catch(_: FirebaseAuthInvalidCredentialsException) { error="Check your email and password." }
        catch(_: FirebaseAuthInvalidUserException) { error="This sign-in is unavailable. Check your email." }
        catch(e: FirebaseFirestoreException) {
            error=when(e.code) {
                FirebaseFirestoreException.Code.PERMISSION_DENIED -> "Access denied. Check your role, request status or whether the record changed."
                FirebaseFirestoreException.Code.UNAVAILABLE -> "Connection lost. Reconnect and retry."
                else -> "Operation failed. Check the current state and retry."
            }
        }
        catch(e: IllegalArgumentException) { error=e.message ?: "Check the entered values." }
        catch(e: IllegalStateException) { error=e.message ?: "Reload the workspace." }
        catch(_: Exception) { error="Could not complete the operation. Check your details and connection." }
        finally { busy=false }
    }
}

@Composable
private fun Brand() {
    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        Image(painterResource(R.drawable.ordo_mark),null,Modifier.size(25.dp))
        Text("ORDO",fontSize=20.sp,fontWeight=FontWeight.Black,letterSpacing=1.sp)
    }
}
@Composable
private fun Heading(value:String) { Text(localize(value),fontSize=24.sp,fontWeight=FontWeight.Bold) }
@Composable
private fun Subhead(value:String) { Text(localize(value),fontSize=16.sp,fontWeight=FontWeight.Bold) }
@Composable
private fun Quiet(value:String) { Text(localize(value),fontSize=13.sp,color=Muted) }
@Composable
private fun ErrorLine(value:String) {
    if(value.isNotEmpty()) Text(value,color=Danger,modifier=Modifier.fillMaxWidth().background(Color(0xfffff4f2),Shape).padding(10.dp))
}
@Composable
private fun Primary(text:String,enabled:Boolean=true,action:()->Unit) {
    Button(onClick=action,enabled=enabled,shape=Shape,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)) { Text(localize(text)) }
}
@Composable
private fun Plain(text:String,enabled:Boolean=true,action:()->Unit) {
    OutlinedButton(onClick=action,enabled=enabled,shape=Shape,modifier=Modifier.heightIn(min=48.dp)) { Text(localize(text)) }
}

@Composable
private fun Workspace(auth:FirebaseAuth,db:FirebaseFirestore,setFrench:(Boolean)->Unit) {
    var user by remember { mutableStateOf(auth.currentUser) }
    var bid by rememberSaveable { mutableStateOf("atlas") }
    DisposableEffect(auth) {
        val listener=FirebaseAuth.AuthStateListener { user=it.currentUser }
        auth.addAuthStateListener(listener)
        onDispose { auth.removeAuthStateListener(listener) }
    }
    val account=user
    val context=LocalContext.current
    if(account==null) {
        LaunchedEffect(Unit) { cancelMorningSummary(context) }
        SignIn(auth,bid){bid=it}
        return
    }
    key(account.uid,bid) {
        val store=remember { Store(db,bid,account.uid) }
        var business by remember { mutableStateOf<Business?>(null) }
        var allowed by remember { mutableStateOf(false) }
        var error by remember { mutableStateOf("") }
        DisposableEffect(store) {
            val listener=store.ref("members",account.uid).addSnapshotListener { s,e->
                if(e!=null){allowed=false;error="Workspace access could not be verified."}
                else if(s!=null){allowed=s.flag("active")&&s.text("role")=="owner";error=if(allowed)"" else "This account does not have owner access."}
            }
            onDispose { listener.remove() }
        }
        if(allowed) DisposableEffect(store) {
            val listener=store.root.addSnapshotListener { s,e->
                if(e!=null)error="Business details could not be loaded."
                else if(s?.exists()==true)business=Business(s)
            }
            onDispose { listener.remove() }
        }
        val current=business
        if(allowed&&current!=null&&error.isEmpty()) Owner(store,current,account.email.orEmpty(),setFrench){cancelMorningSummary(context);auth.signOut()}
        else Column(Modifier.safeDrawingPadding().padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Brand()
            if(error.isEmpty()) Quiet("Loading workspace…") else ErrorLine(error)
            Plain("Sign out"){auth.signOut()}
        }
    }
}

@Composable
private fun SignIn(auth:FirebaseAuth,tenant:String,onTenant:(String)->Unit) {
    var bid by rememberSaveable { mutableStateOf(tenant) }
    var email by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    val task=remember { Task() }
    val scope=rememberCoroutineScope()
    Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement=Arrangement.spacedBy(14.dp)){
        Brand();Heading("Sign in");Quiet("Owner workspace")
        OutlinedTextField(bid,{bid=it},Modifier.fillMaxWidth(),label={Text(localize("Business ID"))},singleLine=true)
        OutlinedTextField(email,{email=it},Modifier.fillMaxWidth(),label={Text(localize("Email"))},singleLine=true,
            keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Email))
        OutlinedTextField(password,{password=it},Modifier.fillMaxWidth(),label={Text(localize("Password"))},singleLine=true,
            visualTransformation=PasswordVisualTransformation(),keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password))
        ErrorLine(task.error);if(notice.isNotEmpty())Quiet(notice)
        Primary("Sign in",!task.busy&&email.isNotBlank()&&password.isNotEmpty()){
            scope.launch{task.run{
                val id=bid.trim().lowercase()
                require(id.matches(Regex("[a-z0-9_-]{1,80}"))){"Enter a valid business ID."}
                onTenant(id)
                auth.signInWithEmailAndPassword(email.trim(),password).await()
                password=""
            }}
        }
        Plain("Reset password",!task.busy&&email.isNotBlank()){
            scope.launch{task.run{auth.sendPasswordResetEmail(email.trim()).await();notice="Reset requested. Retrieve the link from the Auth emulator."}}
        }
    }
}

private data class Event(val id:String,val title:String,val sub:String,val group:String,val stamp:Long,val target:String)
@Composable
private fun Owner(store:Store,business:Business,email:String,setFrench:(Boolean)->Unit,logout:()->Unit) {
    val french=LocalFrench.current
    var route by rememberSaveable { mutableStateOf("home") }
    var receiptBack by rememberSaveable { mutableStateOf("home") }
    var stockLocation by rememberSaveable { mutableStateOf("main") }
    var search by rememberSaveable { mutableStateOf("") }
    var tab by rememberSaveable { mutableStateOf("All") }
    var muted by remember { mutableStateOf(false) }
    var seen by remember { mutableStateOf(setOf<String>()) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val records=remember { mutableStateMapOf<String,List<DocumentSnapshot>>() }
    val synced=remember { mutableStateMapOf<String,Boolean>() }
    var error by remember { mutableStateOf("") }
    val groups=listOf("products","stocks","sales","payments","stockCounts","stores")
    LaunchedEffect(Unit) { while(true){now=System.currentTimeMillis();delay(1000)} }
    DisposableEffect(store) {
        val subs=groups.map { group ->
            val base=store.list(group)
            val query=if(group in listOf("products","stocks","stores"))base.limit(1001) else base.orderBy("createdAt",Query.Direction.DESCENDING).limit(100)
            query.addSnapshotListener(MetadataChanges.INCLUDE){snapshot,e->
                if(e!=null)error="Workspace data could not be loaded. Check access and connectivity."
                else if(snapshot!=null){
                    records[group]=snapshot.documents.filter{!it.metadata.hasPendingWrites()}
                    synced[group]=!snapshot.metadata.isFromCache
                }
            }
        }
        onDispose { subs.forEach{it.remove()} }
    }
    fun list(group:String)=records[group].orEmpty()
    fun find(group:String,id:String)=list(group).firstOrNull{it.id==id}
    fun paid(s:DocumentSnapshot)=s.text("method")=="cash"||find("payments",s.id)!=null
    val screen=route.substringBefore('/')
    val id=route.substringAfter('/',"")
    val stores=listOf("main" to business.store)+list("stores").map { it.id to it.text("name") }
    val dashboardStore=id.takeIf { screen=="stores" && stores.any { location->location.first==it } }
    val watchedStock=dashboardStore?:stockLocation
    var branchStock by remember(watchedStock) { mutableStateOf<List<DocumentSnapshot>>(emptyList()) }
    DisposableEffect(store,watchedStock){
        val branch=if(watchedStock=="main")null else store.ref("stores",watchedStock).collection("stocks")
            .addSnapshotListener { snapshot, _ -> if(snapshot!=null)branchStock=snapshot.documents }
        onDispose{branch?.remove()}
    }
    val scopedStock=if(watchedStock=="main")list("stocks") else branchStock
    val online=groups.all{synced[it]==true}&&error.isEmpty()
    val stock=list("products").filter{it.flag("active")}
    val sales=list("sales")
    var reportDate by rememberSaveable { mutableStateOf<String?>(null) }
    var monthly by rememberSaveable { mutableStateOf(false) }
    val today = business.day(now)
    val selectedDate = reportDate?.let { java.time.LocalDate.parse(it) } ?: today
    val period = if(monthly) selectedDate.withDayOfMonth(1) else selectedDate
    var totals by remember(store,period,monthly,dashboardStore) { mutableStateOf<DailySummary?>(null) }
    val context = LocalContext.current
    val notificationAccess = OwnerNotificationPermission(store, business)
    LaunchedEffect(store,period,monthly,dashboardStore,screen,sales,list("payments"),list("stockCounts"),online) {
        if (online&&(screen=="home"||dashboardStore!=null)) {
            try { totals=store.dailySummary(period,business.zone,monthly,dashboardStore) }
            catch (error: CancellationException) { throw error }
            catch (_: Exception) { totals=null }
        }
    }
    val events=buildList {
        for(s in sales){
            if(!muted)add(Event("s"+s.id,"Sale "+short(s.id),s.text("name"),"Sales",s.millis(),"sale/"+s.id))
            for (line in s.saleItems().filter { it["low"] == true }) {
                val product = line["product"].toString()
                val target = if (s.text("store") in listOf("", "main")) "stock/$product" else "sale/"+s.id
                add(Event("l"+s.id+product,"Low stock",line["name"].toString(),"Stock",s.millis(),target))
            }
        }
        for(c in list("stockCounts").filter{it.flag("low")})add(Event("c"+c.id,"Low stock after count",
            find("products",c.text("product"))?.text("name")?:c.text("product"),"Stock",c.millis(),if(c.text("store") in listOf("", "main")) "stock/"+c.text("product") else "stock"))
    }.sortedByDescending{it.stamp}
    StockNotifications(events.filter { it.group=="Stock" }, online)
    val unread=events.count{it.id !in seen}
    val back={route=when { screen=="sale"->receiptBack; route=="inbox"->"home"; else->screen }}
    BackHandler(id.isNotEmpty()||route=="inbox",onBack=back)
    Scaffold(containerColor=Color.White,topBar={
        Column(Modifier.statusBarsPadding().fillMaxWidth()){
            Row(Modifier.fillMaxWidth().padding(horizontal=16.dp,vertical=8.dp),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                Column { Brand();Quiet(business.name+" · "+business.store) }
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)){
                    Text(if(online)"Live" else "Offline",color=if(online)Action else Warning,fontSize=12.sp)
                    OutlinedButton(onClick={route="inbox"},shape=Shape,modifier=Modifier.heightIn(min=48.dp),
                        contentPadding=PaddingValues(horizontal=9.dp)){
                        Icon(painterResource(R.drawable.ic_inbox),"Inbox")
                        if(unread>0)Text(" "+unread)
                    }
                }
            };HorizontalDivider(color=Line)
        }
    },bottomBar={
        Column(Modifier.navigationBarsPadding()){
            HorizontalDivider(color=Line)
            Row(Modifier.fillMaxWidth().padding(horizontal=4.dp,vertical=3.dp)){
                Nav.forEach { (target,label,icon) ->
                    val selected=screen==target||(screen=="sale"&&receiptBack=="sales")
                    TextButton(onClick={if(target=="stock")stockLocation="main";route=target},modifier=Modifier.weight(1f).heightIn(min=56.dp),
                        colors=ButtonDefaults.textButtonColors(contentColor=if(selected)Action else Ink),
                        shape=Shape,contentPadding=PaddingValues(horizontal=3.dp)) {
                        Column(horizontalAlignment=Alignment.CenterHorizontally) {
                            Icon(painterResource(icon),null,Modifier.size(20.dp))
                            Text(localize(label),fontSize=11.sp,fontWeight=if(selected)FontWeight.Bold else FontWeight.Medium,maxLines=1)
                        }
                    }
                }
            }
        }
    }){ padding ->
        key(route){ LazyColumn(Modifier.padding(padding).fillMaxSize().imePadding(),contentPadding=PaddingValues(16.dp),
            verticalArrangement=Arrangement.spacedBy(9.dp)){
            if(error.isNotEmpty())item{ErrorLine(error)}
            if(!online)item{Quiet(if(records.isEmpty())"Connecting to workspace…" else "Showing last available data. Changes require a connection.")}
            if(id.isNotEmpty())item{Plain("Back",action=back)}
            when {
                route=="home"||dashboardStore!=null -> {
                    val dashboardInventory=if(dashboardStore==null)list("stocks") else scopedStock
                    val dashboardLow=stock.filter{p->dashboardInventory.find{it.id==p.id}?.let{it.num("quantity")<=it.num("threshold")}==true}
                    val dashboardSales=sales.filter { dashboardStore==null||it.text("store").ifEmpty{"main"}==dashboardStore }
                    item{
                        OwnerDashboard(totals,business,stores,today,selectedDate,monthly,
                            {date->reportDate=date?.toString()},{monthly=it},dashboardStore)
                    }
                    item{Section(if(dashboardStore==null)"Main store low stock" else "Low stock");if(dashboardLow.isEmpty())Quiet("No products to show.")}
                    items(dashboardLow.take(3),key={"p"+it.id}){p->StockRow(p,dashboardInventory.find{it.id==p.id}){stockLocation=dashboardStore?:"main";route="stock/"+p.id}}
                    item{Section("Recent sales");if(dashboardSales.isEmpty())Quiet("No sales to show.")}
                    items(dashboardSales.take(5),key={"s"+it.id}){s->ItemRow(s.text("name"),short(s.id)+" · "+if(paid(s))"Paid" else "Unpaid",business.money(s.num("total"))){receiptBack=route;route="sale/"+s.id}}
                }
                route=="sales" -> {
                    item{Heading("Sales");if(sales.isEmpty())Quiet("No sales to show.")}
                    items(sales,key={it.id}){s->ItemRow(s.text("name"),business.time(s.millis()),business.money(s.num("total"))){receiptBack="sales";route="sale/"+s.id}}
                }
                route=="stock" -> {
                    item{Heading("Stock")}
                    item{Scanner{search=it}}
                    item{OutlinedTextField(search,{search=it},Modifier.fillMaxWidth(),label={Text(localize("Search by name or barcode"))},singleLine=true)}
                    val found=stock.filter{p->listOf("name","sku","barcode").any{p.text(it).contains(search.trim(),true)}}
                    if(found.isEmpty())item{Quiet("No products to show.")}
                    items(found,key={it.id}){p->StockRow(p,scopedStock.find{it.id==p.id}){route="stock/"+p.id}}
                }
                screen=="stock"&&id.isNotEmpty() -> {
                    val p=find("products",id);val s=scopedStock.find{it.id==id}
                    item{if(p!=null&&s!=null)StockDetail(p,s,store,business,online,list("stockCounts").filter{it.text("product")==id && it.text("store").ifEmpty{"main"}==stockLocation},stockLocation) else Quiet("Item unavailable.")}
                }
                route=="inbox" -> {
                    item{Heading("Inbox");Quiet("Updates while ORDO is open.")}
                    item{Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                        listOf("All","Stock","Sales").forEach { label ->
                            FilterChip(tab==label,{tab=label},{Text(localize(label),fontSize=12.sp)},modifier=Modifier.heightIn(min=48.dp))
                        }
                    }}
                    val feed=events.filter{tab=="All"||tab==it.group}
                    if(feed.isEmpty())item{Quiet("No activity in this view.")}
                    items(feed,key={it.id}){e->
                        ItemRow(e.title,e.sub,business.time(e.stamp),if(e.id in seen)"" else "Unread"){seen=seen+e.id;receiptBack="inbox";if(e.target.startsWith("stock"))stockLocation="main";route=e.target}
                    }
                }
                screen=="sale" -> item{
                    val s=find("sales",id)
                    if(s==null) Quiet("Receipt unavailable.") else {
                        Heading("Sale "+short(id))
                        Fields(s.saleItems().map { line -> line["name"].toString() to (line["quantity"].toString()+" × "+business.money((line["price"] as Number).toLong())) })
                        if(s.text("customer").isNotEmpty()) Fields(listOf("Customer" to s.text("customer")))
                        Fields(listOf("Total" to business.money(s.num("total")),
                            "Payment" to (if(paid(s))"Paid · Cash" else "Unpaid"),"Register" to s.text("register"),"Cashier" to s.text("actor"),"Recorded" to business.time(s.millis())))
                    }
                }
                route=="stores" -> item {
                    StoreSettings(store, stores, online){route="stores/"+it}
                }
                route=="more" -> item{
                    Column(verticalArrangement=Arrangement.spacedBy(9.dp)){
                        Heading("Settings")
                        Subhead("Language")
                        val french=LocalFrench.current
                        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            FilterChip(!french,{setFrench(false)},{Text("English")})
                            FilterChip(french,{setFrench(true)},{Text("Français")})
                        }
                        Section("Business")
                        Fields(listOf("Business" to business.name,"Store" to business.store,"Currency" to business.currency,"Timezone" to business.zone.id,"Role" to "Owner","Account" to email))
                        Section("Notifications");Plain(if(muted)"Show sales in inbox" else "Mute sales in inbox"){muted=!muted}
                        Quiet("Stock alerts remain visible.")
                        OwnerNotificationSettings(notificationAccess)
                        Plain("Sign out",action=logout)
                    }
                }
            }
        }}
    }
}

@Composable
private fun StoreSettings(store: Store, stores: List<Pair<String,String>>, online: Boolean, openStore:(String)->Unit) {
    val scope = rememberCoroutineScope()
    val task = remember { Task() }
    var name by rememberSaveable { mutableStateOf("") }
    var notice by remember { mutableStateOf("") }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Heading("Stores")
        stores.forEach { (id,label) -> ItemRow(label,"",localize("Overview")){openStore(id)} }
        Section("Add store")
        OutlinedTextField(name, { if (it.length <= 100) name = it }, Modifier.fillMaxWidth(),
            label = { Text(localize("Store name")) }, singleLine = true)
        ErrorLine(task.error)
        if (notice.isNotEmpty()) Text(notice, color = Action)
        Primary("Add store", online && name.isNotBlank() && !task.busy) {
            scope.launch {
                task.run {
                    val target = store.ref("stores", UUID.randomUUID().toString())
                    target.set(mapOf("name" to name.trim())).await()
                    name = ""
                    notice = "Store added."
                }
            }
        }
    }
}

@Composable
private fun Section(name:String) {
    Column { HorizontalDivider(Modifier.padding(vertical=8.dp),color=Line);Subhead(name) }
}
@Composable
private fun ItemRow(title:String,sub:String,value:String,extra:String="",action:()->Unit) {
    Column{
        Row(Modifier.fillMaxWidth().heightIn(min=52.dp).clickable(onClick=action).padding(vertical=7.dp),verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f).padding(end=8.dp)){Text(title,fontSize=14.sp,fontWeight=FontWeight.SemiBold);Quiet(sub)}
            Column(horizontalAlignment=Alignment.End){Text(localize(value),fontSize=13.sp,fontWeight=FontWeight.SemiBold);if(extra.isNotEmpty())Quiet(extra)}
        };HorizontalDivider(color=Line)
    }
}
@Composable
private fun StockRow(product:DocumentSnapshot,stock:DocumentSnapshot?,action:()->Unit) {
    val quantity=stock?.num("quantity")
    ItemRow(product.text("name"),product.text("category"),quantity?.toString()?:"—",
        when{quantity==0L->"Out";quantity!=null&&quantity<=(stock?.num("threshold")?:0)->"Low";else->"On hand"},action)
}
@Composable
private fun Fields(fields:List<Pair<String,String>>) {
    Column(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalArrangement=Arrangement.spacedBy(7.dp)){
        fields.forEach{ (label,value)->
            Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(12.dp)){
                Text(localize(label),color=Muted,fontSize=14.sp)
                Text(value,Modifier.weight(1f),textAlign=TextAlign.End,fontSize=14.sp)
            }
        }
    }
}

@Composable
private fun StockDetail(product:DocumentSnapshot,stock:DocumentSnapshot,store:Store,b:Business,online:Boolean,recent:List<DocumentSnapshot>,stockLocation:String) {
    val scope=rememberCoroutineScope()
    var base by remember { mutableStateOf<DocumentSnapshot?>(null) }
    var count by remember { mutableStateOf("") }
    var costInput by remember { mutableStateOf("") }
    val costRef=stock.text("costRef")
    var currentCost by remember(costRef) { mutableStateOf<Long?>(null) }
    val french=LocalFrench.current
    DisposableEffect(store,costRef){
        val subscription=if(costRef.isEmpty()) null else store.ref("stockCosts",costRef).addSnapshotListener { record, _ ->
            currentCost=record?.getLong("unitCost")
        }
        onDispose { subscription?.remove() }
    }
    var reason by remember { mutableStateOf("") }
    var review by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    var id by remember { mutableStateOf("") }
    val task=remember{Task()}
    Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
        Heading(product.text("name"));Quiet(listOf(product.text("barcode"),product.text("category")).filter(String::isNotBlank).joinToString(" · "))
        Fields(listOf("On hand" to "${stock.num("quantity")} ${product.text("unit")}","Low-stock threshold" to stock.num("threshold").toString(),"Selling price" to b.money(product.num("price"),french),"Purchase price per unit" to (currentCost?.let { b.money(it,french) } ?: localize("Not recorded"))))
        if(notice.isNotEmpty())Text(notice,color=Action)
        val original=base
        if(original==null)Primary("Start physical count",online){base=stock;count=stock.num("quantity").toString();costInput="";reason="";review=false;id=UUID.randomUUID().toString();task.error="";notice=""}
        else {
            Subhead(if(review)"Review adjustment" else "Physical count")
            OutlinedTextField(count,{count=it},Modifier.fillMaxWidth(),readOnly=review,label={Text(localize("Counted quantity"))},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number))
            OutlinedTextField(reason,{if(it.length<=240)reason=it},Modifier.fillMaxWidth(),readOnly=review,label={Text(localize("Reason"))})
            OutlinedTextField(costInput,{costInput=it},Modifier.fillMaxWidth(),readOnly=review,
                label={Text(localize("New purchase price per unit")+" ("+b.currency+")")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal))
            val n=count.toLongOrNull()
            val unitCost=runCatching { b.parseUnitCost(costInput) }
            if(review)Text("Adjustment "+((n?:0)-original.num("quantity")).toString()+" "+product.text("unit"))
            if(original.num("version")!=stock.num("version"))ErrorLine("Stock changed. Cancel and start a new count.")
            ErrorLine(task.error)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Plain("Cancel",!task.busy){base=null}
                Button(onClick={
                    if(!review)review=true else scope.launch{task.run{store.count(original,requireNotNull(n),reason,id,unitCost.getOrThrow(),stockLocation);base=null;notice="Count posted."}}
                },enabled=online&&!task.busy&&n!=null&&n in 0..1_000_000&&(n!=original.num("quantity")||costInput.isNotBlank())&&unitCost.isSuccess&&reason.trim().length>=3&&original.num("version")==stock.num("version"),
                    shape=Shape,modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text(if(review)"Post adjustment" else "Review")}
            }
        }
        Section("Recent adjustments")
        if(recent.isEmpty()) Quiet("No physical count adjustments.") else recent.forEach{
            Fields(listOf(it.text("reason") to "${it.num("prior")} → ${it.num("quantity")}", "Recorded" to b.time(it.millis())))
        }
    }
}

@Composable
private fun StockNotifications(events: List<Event>, online: Boolean) {
    val context = LocalContext.current
    var seen by remember { mutableStateOf<Set<String>?>(null) }
    LaunchedEffect(events, online) {
        if (!online || context.resources.configuration.smallestScreenWidthDp >= 600) return@LaunchedEffect
        val previous = seen
        seen = events.map { it.id }.toSet()
        if (previous == null || events.none { it.id !in previous && System.currentTimeMillis() - it.stamp < 60_000 })
            return@LaunchedEffect
        showOwnerNotification(context,1,"stock","Stock needs attention","Open ORDO to view the stock alert.")
    }
}

private data class NotificationAccess(val allowed: Boolean, val request: () -> Unit)

@Composable
private fun OwnerNotificationPermission(store: Store, business: Business): NotificationAccess {
    val context = LocalContext.current
    var allowed by remember { mutableStateOf(notificationsAllowed(context)) }
    val prompt = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = notificationsAllowed(context) }
    LaunchedEffect(store) {
        val prefs = context.getSharedPreferences("ordo-notifications", Context.MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= 33 && !allowed && !prefs.getBoolean("permission-requested",false)) {
            prefs.edit().putBoolean("permission-requested",true).apply()
            prompt.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
    LaunchedEffect(store, business.zone, allowed) {
        if (allowed) scheduleMorningSummary(context, store, business.zone)
    }
    return NotificationAccess(allowed) {
        if (Build.VERSION.SDK_INT >= 33) prompt.launch(Manifest.permission.POST_NOTIFICATIONS)
        else context.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,context.packageName))
    }
}

@Composable
private fun OwnerNotificationSettings(access: NotificationAccess) {
    val context = LocalContext.current
    Quiet("Morning summary at 8:00 a.m. in the business time zone.")
    if (access.allowed) Plain("Send test notification") {
        showOwnerNotification(context, 3, "stock", "ORDO test notification", "Example stock alert. This test did not change inventory.")
    }
    else Plain("Enable notifications",action=access.request)
}
