package expo.modules.rideralert

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RiderAlertModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("RiderAlert")

    Function("overlay") { Settings.canDrawOverlays(context) }

    Function("unrestricted") {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      power.isIgnoringBatteryOptimizations(context.packageName)
    }

    // Google Play allows the direct battery question only to a few kinds of apps, so this opens the app's settings
    Function("settings") { overlay: Boolean ->
      val screen = if (overlay) Settings.ACTION_MANAGE_OVERLAY_PERMISSION else Settings.ACTION_APPLICATION_DETAILS_SETTINGS
      val app = Uri.fromParts("package", context.packageName, null)
      context.startActivity(Intent(screen, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    // Android lets an app open itself from the background once it may show over other apps
    Function("open") {
      if (Settings.canDrawOverlays(context)) {
        ringing = appContext.currentActivity == null
        context.startActivity(
          context.packageManager.getLaunchIntentForPackage(context.packageName)?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
      }
    }

    // While a rider is online a request also shows on a locked phone
    Function("overLock") { on: Boolean ->
      val activity = appContext.currentActivity
      activity?.runOnUiThread { overLock(activity, on) }
    }
  }
}
