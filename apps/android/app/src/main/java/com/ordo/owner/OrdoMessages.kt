package com.ordo.owner

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class OrdoMessages : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val destination=message.data["destination"]
        if (destination !in listOf("history","inbox")) return
        channel(this)
        val manager=getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        val open=PendingIntent.getActivity(this,1,Intent(this,HostedActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("destination",destination),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(421,Notification.Builder(this,"ordo-activity").setSmallIcon(R.drawable.ic_inbox)
            .setContentTitle("ORDO updates").setContentText("Open your inbox to review new updates.")
            .setContentIntent(open).setAutoCancel(true).build())
    }

    companion object {
        fun channel(context: Context) {
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel("ordo-activity","ORDO activity",NotificationManager.IMPORTANCE_DEFAULT))
        }
    }
}
