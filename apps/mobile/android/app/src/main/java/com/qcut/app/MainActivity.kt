package com.qcut.app

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /** Name of the root component registered from JavaScript (index.js / app.json). */
  override fun getMainComponentName(): String = "QCut"

  /**
   * [DefaultReactActivityDelegate] with one launch prop: `mapsKeyConfigured` tells JS whether a Google Maps key was
   * supplied at build time (app/build.gradle). Without it the app never mounts a MapView and shows the list instead.
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        override fun getLaunchOptions(): Bundle =
            Bundle().apply { putBoolean("mapsKeyConfigured", BuildConfig.MAPS_KEY_SET) }
      }
}
