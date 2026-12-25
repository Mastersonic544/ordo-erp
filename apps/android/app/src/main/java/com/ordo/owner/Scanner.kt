package com.ordo.owner

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer

@Composable
internal fun Scanner(startImmediately: Boolean = false, onFound: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current
    var active by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        active = it
        if (!it) error = "Camera permission denied. Enter the barcode manually."
    }
    LaunchedEffect(startImmediately) {
        if (startImmediately) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) active = true
            else permission.launch(Manifest.permission.CAMERA)
        }
    }
    OutlinedButton(onClick = {
        error = ""
        if (active) active = false
        else if (ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) active = true
        else permission.launch(Manifest.permission.CAMERA)
    }, modifier = Modifier.heightIn(min = 48.dp)) { Text(if (active) "Close scanner" else "Scan barcode") }
    if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
    if (!active) return
    val view = remember { PreviewView(context) }
    val callback by rememberUpdatedState(onFound)
    AndroidView(factory = { view }, modifier = Modifier.fillMaxWidth().height(220.dp))
    DisposableEffect(lifecycle, view) {
        val future = ProcessCameraProvider.getInstance(context)
        val executor = java.util.concurrent.Executors.newSingleThreadExecutor()
        val main = ContextCompat.getMainExecutor(context)
        val reader = MultiFormatReader()
        var disposed = false
        var lastCode = ""
        var lastTime = 0L
        val preview = Preview.Builder().build().apply { setSurfaceProvider(view.surfaceProvider) }
        val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        analysis.setAnalyzer(executor) { image ->
            try {
                val plane = image.planes[0]
                val bytes = ByteArray(plane.buffer.remaining())
                plane.buffer.get(bytes)
                val source = PlanarYUVLuminanceSource(bytes, plane.rowStride, image.height, 0, 0, image.width, image.height, false)
                val match = reader.decodeWithState(BinaryBitmap(HybridBinarizer(source))).text
                val now = android.os.SystemClock.elapsedRealtime()
                if (match != lastCode || now - lastTime > 1400L) {
                    lastCode = match
                    lastTime = now
                    main.execute { if (!disposed && active) callback(match) }
                }
            } catch (_: ReaderException) {
            } finally {
                reader.reset()
                image.close()
            }
        }
        future.addListener({
            if (!disposed) try {
                future.get().bindToLifecycle(lifecycle, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            } catch (_: Exception) {
                error = "Camera unavailable. Enter the barcode manually."
                active = false
            }
        }, main)
        onDispose {
            disposed = true
            analysis.clearAnalyzer()
            if (future.isDone) runCatching { future.get().unbind(preview, analysis) }
            executor.shutdown()
        }
    }
}
