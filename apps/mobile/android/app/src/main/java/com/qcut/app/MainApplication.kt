package com.qcut.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here.
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    createNotificationChannels()
    loadReactNative(this)
  }

  /**
   * Push channels from docs/API.md §9.1. The server sets `channelId` on every visible push:
   *  - `qcut_turn` (high importance, sound + vibration, heads-up): YOUR_TURN, NEAR, CHAIR_CHANGED, CALL_WITHDRAWN,
   *    UNDO_CORRECTION, BACK_IN_LINE_RESTORED, BREAK_ENDED, NUDGE;
   *  - `qcut_default` for everything else (also the FCM fallback channel, see firebase.json).
   * Creating an existing channel is a no-op, so this is safe on every launch. Names follow the device language.
   */
  private fun createNotificationChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = getSystemService(NotificationManager::class.java) ?: return
    val turn =
      NotificationChannel("qcut_turn", getString(R.string.channel_turn_name), NotificationManager.IMPORTANCE_HIGH).apply {
        description = getString(R.string.channel_turn_description)
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 600, 300, 600, 300, 900)
        setSound(
          RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION),
          AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build(),
        )
        lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
      }
    val other =
      NotificationChannel("qcut_default", getString(R.string.channel_default_name), NotificationManager.IMPORTANCE_DEFAULT).apply {
        description = getString(R.string.channel_default_description)
      }
    nm.createNotificationChannels(listOf(turn, other))
  }
}
