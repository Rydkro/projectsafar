package expo.modules.rideralert

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Set just before a ride request opens the app. Not part of the intent, which other apps could imitate */
internal var ringing = false

internal fun overLock(activity: Activity, on: Boolean) {
  if (Build.VERSION.SDK_INT >= 27) {
    activity.setShowWhenLocked(on)
    activity.setTurnScreenOn(on)
  }
}

/** Android decides while the app opens if the screen turns on. Later it waits 10 of the rider's 20 seconds */
class RiderAlertPackage : Package {
  override fun createReactActivityLifecycleListeners(context: Context) =
    listOf(object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        if (ringing) overLock(activity, true)
        ringing = false
      }
    })
}
