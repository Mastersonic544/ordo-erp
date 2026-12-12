package com.ordo.owner

import android.Manifest
import android.content.pm.PackageManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.print.PrintManager
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject

private const val ordoHost = "ordo.ordo-workspace-demo.workers.dev"

class HostedActivity : ComponentActivity() {
    private lateinit var web: WebView
    private var scannerOpen by mutableStateOf(false)
    private var pdf: ByteArray? = null
    private var picker: ValueCallback<Array<Uri>>? = null
    private val pickPicture = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        picker?.onReceiveValue(uri?.let { arrayOf(it) })
        picker = null
    }
    private val pushPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if(granted)sendPushToken() else sendToPage("ordo:push-token","")
    }
    private val saveDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
        val bytes = pdf
        pdf = null
        if (uri != null && bytes != null) runCatching { contentResolver.openOutputStream(uri)?.use { it.write(bytes) } }
    }

    private fun trusted(uri: Uri?): Boolean = uri?.scheme == "https" && uri.host == ordoHost && (uri.port == -1 || uri.port == 443)
    private fun atOrdo() = trusted(web.url?.let(Uri::parse))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if(FirebaseApp.getApps(this).none{it.name=="[DEFAULT]"})FirebaseApp.initializeApp(this,
            FirebaseOptions.Builder().setProjectId("ordo-workspace-demo").setGcmSenderId("277900774027")
                .setApplicationId("1:277900774027:android:2c5638184d3c47f8fee28e")
                .setApiKey("AIzaSyCSGRV_WF5dAuYZ5w371QTmiej48a63L0E").build())
        OrdoMessages.channel(this)
        web = WebView(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (trusted(request.url)) return false
                if (request.isForMainFrame && request.hasGesture() && request.url.scheme in listOf("mailto", "https")) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                if (!atOrdo()) return false
                picker?.onReceiveValue(null)
                picker = callback
                pickPicture.launch("image/*")
                return true
            }
        }
        web.addJavascriptInterface(PhoneBridge(), "OrdoPhone")
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) openPage(intent)
        setContent {
            MaterialTheme {
                BackHandler {
                    if (scannerOpen) scannerOpen = false else if (web.canGoBack()) web.goBack() else finish()
                }
                Surface(Modifier.fillMaxSize().systemBarsPadding()) {
                    AndroidView(factory = { web }, modifier = Modifier.fillMaxSize())
                    if (scannerOpen) AlertDialog(
                        onDismissRequest = { scannerOpen = false },
                        title = { Text("Scan barcode") },
                        text = { Column { Scanner(startImmediately = true) { code ->
                            scannerOpen = false
                            sendToPage("ordo:barcode",code)
                        } } },
                        confirmButton = { TextButton(onClick = { scannerOpen = false }, modifier = Modifier.padding(4.dp)) { Text("Close") } },
                    )
                }
            }
        }
    }

    private fun openPage(intent: Intent?) {
        val destination=intent?.getStringExtra("destination")
        web.loadUrl("https://$ordoHost/"+if(destination in listOf("history","inbox"))"#/$destination" else "")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if(intent.getStringExtra("destination") in listOf("history","inbox"))openPage(intent)
    }

    private fun sendToPage(event:String,value:String){
        if(atOrdo())web.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent("+JSONObject.quote(event)+",{detail:"+JSONObject.quote(value)+"}));",null)
    }

    private fun sendPushToken(){
        FirebaseMessaging.getInstance().token.addOnCompleteListener { result ->
            sendToPage("ordo:push-token",if(result.isSuccessful)result.result else "")
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        web.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        web.removeJavascriptInterface("OrdoPhone")
        web.destroy()
        super.onDestroy()
    }

    inner class PhoneBridge {
        @JavascriptInterface
        fun scanBarcode() = runOnUiThread { if (atOrdo()) scannerOpen = true }

        @JavascriptInterface
        fun requestPush() = runOnUiThread {
            if(!atOrdo())return@runOnUiThread
            if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                pushPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            else sendPushToken()
        }

        @JavascriptInterface
        fun printReceipt() = runOnUiThread {
            if (!atOrdo()) return@runOnUiThread
            getSystemService(PrintManager::class.java).print("ORDO receipt", web.createPrintDocumentAdapter("ORDO receipt"), null)
        }

        @JavascriptInterface
        fun savePdf(data: String, name: String) = runOnUiThread {
            if (!atOrdo() || pdf != null || data.length > 4_000_000 || !name.matches(Regex("[A-Za-z0-9_-]+\\.pdf"))) return@runOnUiThread
            pdf = runCatching { Base64.decode(data, Base64.DEFAULT) }.getOrNull()?.takeIf {
                it.size >= 5 && String(it, 0, 5, Charsets.US_ASCII) == "%PDF-"
            }
            if (pdf != null) saveDocument.launch(name)
        }
    }
}
