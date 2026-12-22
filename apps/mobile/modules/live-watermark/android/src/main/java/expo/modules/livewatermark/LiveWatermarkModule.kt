package expo.modules.livewatermark

import android.app.Activity
import android.app.Application
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.system.Os
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.WeakHashMap
import java.util.zip.ZipFile
import us.zoom.sdk.ZoomSDK

/**
 * Live classes on top of Zoom's own meeting screen (an activity of its own, which covers the
 * React Native classroom):
 *  - CLAUDE.md rule 3: the sliding user watermark (name, user ref, session ref) on every Zoom
 *    activity while a class is open. Touches pass through it.
 *  - The live quiz prompt (desktop: QuizPrompt). "Start Quiz" minimises the meeting the way
 *    Zoom's own Back key does (the meeting keeps running) and tells JS to open the quiz in the
 *    classroom's Q&A panel. returnToMeeting() brings Zoom's meeting screen back.
 *  - The learner's "Class Activities" button and split Q&A / Quiz panel (ClassActivities.kt).
 * Capture blocking (FLAG_SECURE) is set separately on every activity by
 * plugins/with-live-classes.js.
 */
class LiveWatermarkModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LiveWatermark")

    Events("onQuizStart", "onClassActivitiesToggle")

    OnCreate {
      install()
      LiveWatermark.onQuizStart = { launchId -> sendEvent("onQuizStart", mapOf("launchId" to launchId)) }
      ClassActivities.onToggle = { open -> sendEvent("onClassActivitiesToggle", mapOf("open" to open)) }
    }

    OnDestroy {
      LiveWatermark.onQuizStart = null
      ClassActivities.onToggle = null
    }

    /** Learner in a Zoom meeting: the Class Activities button and split panel (ClassActivities.kt). */
    Function("setClassActivities") { enabled: Boolean, dark: Boolean ->
      install()
      ClassActivities.configure(enabled, dark)
    }

    Function("setClassActivitiesBadge") { show: Boolean -> ClassActivities.setBadge(show) }

    Function("setClassActivitiesOpen") { open: Boolean -> ClassActivities.setOpen(open) }

    Function("show") { name: String, detail: String ->
      install()
      LiveWatermark.show(name, detail)
    }

    Function("hide") { LiveWatermark.hide() }

    Function("showQuizPrompt") { launchId: String, title: String, body: String ->
      LiveWatermark.showQuizPrompt(launchId, title, body)
    }

    Function("hideQuizPrompt") { LiveWatermark.hideQuizPrompt() }

    Function("returnToMeeting") {
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@Function false
      LiveWatermark.returnToMeeting(context)
    }

    Function("getZoomNativeSupport") {
      val context = appContext.reactContext ?: appContext.currentActivity
      if (context == null) {
        return@Function mapOf(
          "supported" to false,
          "reason" to "SDK_LOAD_FAILED",
          "processAbi" to "unknown",
          "deviceAbis" to Build.SUPPORTED_ABIS.toList(),
          "packagedAbis" to emptyList<String>(),
          "message" to "Android context is not ready yet. Please try joining again.",
        )
      }
      ZoomNativeSupport.check(context)
    }
  }

  private fun install() {
    val app = appContext.reactContext?.applicationContext as? Application ?: return
    LiveWatermark.install(app)
  }
}

internal data class QuizPrompt(val launchId: String, val title: String, val body: String)

internal object LiveWatermark : Application.ActivityLifecycleCallbacks {
  private const val TAG = "GifsLiveWatermark"
  private val main = Handler(Looper.getMainLooper())
  private var installed = false
  private var name: String? = null
  private var detail: String = ""
  private var prompt: QuizPrompt? = null
  private val overlays = WeakHashMap<Activity, WatermarkView>()
  private var lastResumed: java.lang.ref.WeakReference<Activity>? = null
  var onQuizStart: ((String) -> Unit)? = null

  fun install(app: Application) {
    main.post {
      if (installed) return@post
      installed = true
      app.registerActivityLifecycleCallbacks(this)
    }
  }

  fun show(name: String, detail: String) {
    main.post {
      this.name = name
      this.detail = detail
      overlays.values.forEach { it.setText(name, detail) }
      // Back in Zoom's meeting screen minimises the meeting instead of leaving it.
      runCatching { ZoomSDK.getInstance().zoomUIService?.enableMinimizeMeeting(true) }
    }
  }

  fun hide() {
    main.post {
      name = null
      prompt = null
      overlays.keys.toList().forEach { detach(it) }
    }
  }

  fun showQuizPrompt(launchId: String, title: String, body: String) {
    main.post {
      prompt = QuizPrompt(launchId, title, body)
      overlays.values.forEach { it.setPrompt(prompt) }
    }
  }

  fun hideQuizPrompt() {
    main.post {
      prompt = null
      overlays.values.forEach { it.setPrompt(null) }
    }
  }

  /**
   * Zoom's meeting screen back in front (Return to meeting, after the quiz). The Zoom SDK must be
   * called on the main thread (getMeetingService throws IllegalThreadStateException elsewhere,
   * and JS calls arrive on the JS thread), so the work is posted there; the result is only
   * whether Zoom is in the app at all.
   */
  fun returnToMeeting(requested: Context): Boolean {
    val hasZoom = runCatching { Class.forName("us.zoom.sdk.ZoomSDK", false, requested.classLoader) }.isSuccess
    if (!hasZoom) return false
    main.post {
      val service = runCatching { ZoomSDK.getInstance().meetingService }.getOrNull()
      if (service == null) {
        Log.w(TAG, "returnToMeeting: Zoom meeting service unavailable")
        return@post
      }
      // Never start Zoom's screen from an activity that is gone (e.g. the meeting screen that
      // was just closed): use the activity in front instead.
      val alive = (requested as? Activity)?.takeIf { !it.isFinishing && !it.isDestroyed }
      val context: Context = alive ?: lastResumed?.get()?.takeIf { !it.isFinishing && !it.isDestroyed } ?: requested
      runCatching { service.returnToMeeting(context) }
        .onFailure { Log.w(TAG, "returnToMeeting failed", it) }
    }
    return true
  }

  /** Learner tapped Start Quiz over the meeting. */
  private fun startQuiz(activity: Activity) {
    val current = prompt ?: return
    prompt = null
    overlays.values.forEach { it.setPrompt(null) }
    onQuizStart?.invoke(current.launchId)
    // Minimise the meeting as Zoom's Back key does: the meeting keeps running and the
    // classroom (with the quiz) is shown.
    runCatching {
      val component = activity as? ComponentActivity
      if (component != null) component.onBackPressedDispatcher.onBackPressed() else @Suppress("DEPRECATION") activity.onBackPressed()
    }
  }

  /** Zoom Meeting SDK activities (meeting, chat, Q&A, polls, participants…). */
  private fun isZoom(activity: Activity): Boolean {
    val cls = activity.javaClass.name
    return cls.startsWith("com.zipow.") || cls.startsWith("us.zoom.")
  }

  private fun attach(activity: Activity) {
    val current = name ?: return
    overlays[activity]?.let {
      it.bringToFront()
      it.setPrompt(prompt)
      return
    }
    val root = activity.window?.decorView as? ViewGroup ?: return
    val view = WatermarkView(activity) { startQuiz(activity) }
    view.setText(current, detail)
    view.setPrompt(prompt)
    root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    overlays[activity] = view
    view.start()
  }

  private fun detach(activity: Activity) {
    overlays.remove(activity)?.let { view ->
      view.stop()
      (view.parent as? ViewGroup)?.removeView(view)
    }
  }

  override fun onActivityResumed(activity: Activity) {
    lastResumed = java.lang.ref.WeakReference(activity)
    runCatching { ClassActivities.onResumed(activity) }
    if (name == null) return
    if (activity.isFinishing || activity.isDestroyed) return
    if (isZoom(activity)) {
      runCatching { attach(activity) }
    } else {
      // Our classroom is in front while the meeting is minimised: no floating Zoom video
      // window (the class goes on; "Return to meeting" brings it back).
      runCatching { ZoomSDK.getInstance().zoomUIService?.hideMiniMeetingWindow() }
    }
  }

  override fun onActivityDestroyed(activity: Activity) {
    runCatching { detach(activity) }
    runCatching { ClassActivities.onDestroyed(activity) }
  }
  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
  override fun onActivityStarted(activity: Activity) {}
  override fun onActivityPaused(activity: Activity) {
    runCatching { ClassActivities.onPaused(activity) }
  }
  override fun onActivityStopped(activity: Activity) {}
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
}

/**
 * Full-screen, touch-transparent layer: one watermark badge that glides between positions,
 * and (when a quiz is running) a tappable Quiz started card at the bottom.
 */
private class WatermarkView(context: Context, private val onStartQuiz: () -> Unit) : FrameLayout(context) {
  private val positions = arrayOf(
    0.08f to 0.14f, 0.32f to 0.34f, 0.12f to 0.56f,
    0.38f to 0.72f, 0.42f to 0.24f, 0.20f to 0.48f,
  )
  private var step = 0
  private val primary = label(11f, Typeface.BOLD, 0xB8)
  private val secondary = label(10f, Typeface.NORMAL, 0x94)
  private val badge = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    val pad = dp(8)
    setPadding(pad + dp(2), pad - dp(3), pad + dp(2), pad - dp(3))
    background = GradientDrawable().apply {
      cornerRadius = dp(8).toFloat()
      setColor(Color.argb(0x57, 15, 11, 19))
    }
    rotation = -14f
    addView(primary)
    addView(secondary)
  }
  private var minimised = false
  private val promptTitle = TextView(context).apply {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
    setTypeface(typeface, Typeface.BOLD)
    setTextColor(Color.WHITE)
  }
  private val promptBody = TextView(context).apply {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
    setTextColor(Color.argb(0xCC, 255, 255, 255))
  }
  private val startButton = TextView(context).apply {
    text = "Start Quiz"
    gravity = Gravity.CENTER
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
    setTypeface(typeface, Typeface.BOLD)
    setTextColor(Color.parseColor("#2b2036"))
    minHeight = dp(48)
    background = GradientDrawable().apply {
      cornerRadius = dp(24).toFloat()
      setColor(Color.parseColor("#b8a4e6"))
    }
    isClickable = true
    isFocusable = true
    contentDescription = "Start Quiz"
    setOnClickListener { onStartQuiz() }
  }
  private val laterButton = TextView(context).apply {
    text = "Later"
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
    setTextColor(Color.argb(0xCC, 255, 255, 255))
    setPadding(dp(12), dp(8), dp(12), dp(8))
    isClickable = true
    isFocusable = true
    setOnClickListener {
      minimised = true
      renderPrompt()
    }
  }
  /** Minimised: a pill that opens the card again. */
  private val pill = TextView(context).apply {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
    setTypeface(typeface, Typeface.BOLD)
    setTextColor(Color.parseColor("#2b2036"))
    setPadding(dp(16), dp(10), dp(16), dp(10))
    background = GradientDrawable().apply {
      cornerRadius = dp(24).toFloat()
      setColor(Color.parseColor("#b8a4e6"))
    }
    isClickable = true
    isFocusable = true
    setOnClickListener {
      minimised = false
      renderPrompt()
    }
  }
  private val card = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(dp(18), dp(14), dp(18), dp(16))
    background = GradientDrawable().apply {
      cornerRadius = dp(22).toFloat()
      setColor(Color.parseColor("#F2251c30"))
      setStroke(dp(1), Color.argb(0x66, 184, 164, 230))
    }
    isClickable = true // the card itself swallows taps so they don't reach the meeting
    val header = LinearLayout(context).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      addView(TextView(context).apply {
        text = "QUIZ STARTED"
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(Color.parseColor("#f2b880"))
      }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      addView(laterButton)
    }
    addView(header)
    addView(promptTitle)
    addView(promptBody, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(12) })
    addView(startButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    addView(TextView(context).apply {
      text = "Opens in the class's Q&A panel. The meeting keeps running."
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      setTextColor(Color.argb(0x99, 255, 255, 255))
      setPadding(0, dp(8), 0, 0)
    })
  }
  private var prompt: QuizPrompt? = null
  private val tick = object : Runnable {
    override fun run() {
      move()
      postDelayed(this, MOVE_EVERY_MS)
    }
  }

  init {
    isClickable = false
    isFocusable = false
    addView(badge, LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    badge.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    addView(card, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply {
      setMargins(dp(16), dp(16), dp(16), dp(96))
    })
    addView(pill, LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply {
      setMargins(dp(16), dp(16), dp(16), dp(96))
    })
    renderPrompt()
  }

  fun setText(name: String, detail: String) {
    primary.text = name
    secondary.text = detail
  }

  fun setPrompt(next: QuizPrompt?) {
    if (next?.launchId != prompt?.launchId) minimised = false
    prompt = next
    renderPrompt()
  }

  private fun renderPrompt() {
    val current = prompt
    promptTitle.text = current?.title ?: ""
    promptBody.text = current?.body ?: ""
    pill.text = if (current != null) "Quiz running · ${current.body.substringAfterLast(" · ")} · Open" else ""
    card.visibility = if (current != null && !minimised) View.VISIBLE else View.GONE
    pill.visibility = if (current != null && minimised) View.VISIBLE else View.GONE
  }

  fun start() {
    removeCallbacks(tick)
    post(tick)
  }

  fun stop() = removeCallbacks(tick)

  private fun move() {
    // Zoom adds its own views over time: stay on top.
    bringToFront()
    if (width == 0 || height == 0) return
    val (left, top) = positions[step % positions.size]
    step += 1
    val maxX = (width - badge.width - dp(12)).coerceAtLeast(dp(12)).toFloat()
    val maxY = (height - badge.height - dp(12)).coerceAtLeast(dp(12)).toFloat()
    badge.animate()
      .translationX((width * left).coerceIn(dp(12).toFloat(), maxX))
      .translationY((height * top).coerceIn(dp(12).toFloat(), maxY))
      .setDuration(900)
      .start()
  }

  private fun label(sizeSp: Float, style: Int, alpha: Int) = TextView(context).apply {
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
    setTypeface(typeface, style)
    setTextColor(Color.argb(alpha, 255, 255, 255))
    maxLines = 1
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  companion object {
    const val MOVE_EVERY_MS = 7_000L
  }
}

/**
 * Preflight check for Zoom Meeting SDK native compatibility.
 *
 * Inspects the running process ABI and packaged APK native libraries WITHOUT touching
 * `ZoomSDK.getInstance()` or triggering `com.zipow.cmmlib.AppContext.<clinit>`, so an
 * x86/x86_64 APK or missing native library never causes a fatal UnsatisfiedLinkError.
 */
internal object ZoomNativeSupport {
  private const val REQUIRED_LIB = "zReflection"
  private const val REQUIRED_SO = "libzReflection.so"
  private const val ZOOM_SDK_CLASS = "us.zoom.sdk.ZoomSDK"

  private fun currentProcessAbi(): String {
    val instructionSet = runCatching {
      val vmRuntimeClass = Class.forName("dalvik.system.VMRuntime")
      val getRuntime = vmRuntimeClass.getMethod("getRuntime")
      val runtime = getRuntime.invoke(null)
      val vmInstructionSet = vmRuntimeClass.getMethod("vmInstructionSet")
      vmInstructionSet.invoke(runtime) as? String
    }.getOrNull()

    when (instructionSet?.lowercase()) {
      "arm64" -> return "arm64-v8a"
      "arm" -> return "armeabi-v7a"
      "x86_64" -> return "x86_64"
      "x86" -> return "x86"
    }

    val machine = runCatching { Os.uname().machine.lowercase() }.getOrNull()
    when {
      machine?.contains("aarch64") == true || machine?.contains("arm64") == true -> return "arm64-v8a"
      machine?.contains("arm") == true -> return "armeabi-v7a"
      machine?.contains("x86_64") == true || machine?.contains("amd64") == true -> return "x86_64"
      machine?.contains("i686") == true || machine == "x86" -> return "x86"
    }

    val candidates = if (Process.is64Bit()) Build.SUPPORTED_64_BIT_ABIS else Build.SUPPORTED_32_BIT_ABIS
    return candidates.firstOrNull() ?: Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
  }

  private fun findPackagedAbis(context: Context): List<String> {
    val found = linkedSetOf<String>()
    val info = context.applicationInfo
    val apks = mutableListOf<String>()
    info.sourceDir?.let { apks.add(it) }
    info.splitSourceDirs?.forEach { apks.add(it) }

    for (apkPath in apks) {
      runCatching {
        ZipFile(apkPath).use { zip ->
          val entries = zip.entries()
          while (entries.hasMoreElements()) {
            val name = entries.nextElement().name
            if (name.startsWith("lib/") && name.endsWith("/$REQUIRED_SO")) {
              val parts = name.split("/")
              if (parts.size == 3 && parts[1].isNotEmpty()) {
                found.add(parts[1])
              }
            }
          }
        }
      }
    }
    return found.toList().sorted()
  }

  fun check(context: Context): Map<String, Any?> {
    val processAbi = currentProcessAbi()
    val deviceAbis = Build.SUPPORTED_ABIS.toList()
    val packagedAbis = findPackagedAbis(context)
    val extractedExists = runCatching {
      val dir = context.applicationInfo.nativeLibraryDir
      dir != null && File(dir, REQUIRED_SO).isFile
    }.getOrDefault(false)

    val hasClass = runCatching {
      Class.forName(ZOOM_SDK_CLASS, false, context.classLoader)
      true
    }.getOrDefault(false)

    if (!hasClass) {
      return mapOf(
        "supported" to false,
        "reason" to "MISSING_NATIVE_LIBRARY",
        "processAbi" to processAbi,
        "deviceAbis" to deviceAbis,
        "packagedAbis" to packagedAbis,
        "message" to "The live classroom Zoom SDK is missing from this app build. Rebuild the Android app and try again.",
      )
    }

    val hasMatchingLib = extractedExists || packagedAbis.contains(processAbi)
    if (!hasMatchingLib) {
      val isX86Process = processAbi == "x86" || processAbi == "x86_64"
      val reason = if (packagedAbis.isEmpty() && !isX86Process) "MISSING_NATIVE_LIBRARY" else "UNSUPPORTED_ARCH"
      val message = if (isX86Process) {
        val deviceSupportsArm = deviceAbis.any { it == "arm64-v8a" || it == "armeabi-v7a" }
        if (deviceSupportsArm) {
          "This app build is running in $processAbi mode, which the Zoom SDK does not support. Install an ARM build (arm64-v8a) to join live classes on this emulator or device."
        } else {
          "Live classes require an ARM Android device (arm64-v8a or armeabi-v7a) or an emulator with ARM64 support. This device runs $processAbi only."
        }
      } else {
        "The Zoom SDK native library is not available for $processAbi in this build. Rebuild the Android app with ARM support and try again."
      }
      return mapOf(
        "supported" to false,
        "reason" to reason,
        "processAbi" to processAbi,
        "deviceAbis" to deviceAbis,
        "packagedAbis" to packagedAbis,
        "message" to message,
      )
    }

    val loadError = try {
      System.loadLibrary(REQUIRED_LIB)
      null
    } catch (t: Throwable) {
      t.javaClass.simpleName
    }

    if (loadError != null) {
      return mapOf(
        "supported" to false,
        "reason" to "SDK_LOAD_FAILED",
        "processAbi" to processAbi,
        "deviceAbis" to deviceAbis,
        "packagedAbis" to packagedAbis,
        "message" to "The Zoom SDK native libraries failed to load on this device ($loadError). Rebuild the app or try on a supported ARM Android device.",
      )
    }

    return mapOf(
      "supported" to true,
      "processAbi" to processAbi,
      "deviceAbis" to deviceAbis,
      "packagedAbis" to packagedAbis,
    )
  }
}
