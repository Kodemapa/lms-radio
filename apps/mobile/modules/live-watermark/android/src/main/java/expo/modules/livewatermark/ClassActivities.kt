package expo.modules.livewatermark

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowInsets
import android.view.WindowInsetsAnimation
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.view.KeyEvent
import android.view.Window
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.interfaces.fabric.ReactSurface
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * Learner "Class Activities" inside Zoom's own meeting screen (Android).
 *
 * The Zoom Meeting SDK (default meeting UI) runs the meeting in an activity of its own and has
 * no embeddable or resizable meeting view in the React Native SDK. So instead of moving the
 * meeting, the Q&A and Quiz are brought into the meeting screen:
 *  - a compact floating "Class Activities" button (with a dot for a new quiz or new Q&A);
 *  - tapping it splits the screen: Zoom's meeting keeps running in the top part (its root view
 *    is given a bottom margin, the same relayout Zoom does on rotation; nothing is restarted or
 *    re-joined), and the bottom part hosts a React Native surface ("GifsClassActivities", see
 *    src/screens/live/ClassActivitiesSurface.tsx) with the Q&A and Quiz tabs;
 *  - a draggable divider resizes the two parts, the chevron (or Back) collapses the panel and the
 *    meeting is full screen again. The surface stays alive while collapsed, so drafts, quiz
 *    answers and the quiz timer (auto-submit) carry on.
 * While the meeting screen is in front, React Native's host lifecycle is handed to it (the app's
 * own activity is paused then), so the surface renders and JS timers keep running; it is handed
 * back as soon as the meeting screen pauses.
 * The watermark (LiveWatermark, on the window's decor view) stays above the panel, and the
 * window keeps FLAG_SECURE (plugins/with-live-classes.js).
 */
internal object ClassActivities {
  const val SURFACE_NAME = "GifsClassActivities"
  private const val TAG = "GifsClassActivities"

  /** Zoom's meeting activities (and their subclasses). Picture-in-picture is excluded. */
  private val MEETING_CLASSES = setOf(
    "com.zipow.videobox.conference.ui.ZmConfActivity",
    "us.zoom.component.businessline.meeting.ZmMainMeetingActivity",
    "com.zipow.videobox.ConfActivity",
  )

  private val main = Handler(Looper.getMainLooper())
  internal var enabled = false
    private set
  internal var dark = false
    private set
  internal var badge = false
    private set
  internal var open = false
    private set
  /** Share of the meeting screen's height given to the panel; the divider changes it. */
  internal var fraction = 0.5f

  var onToggle: ((Boolean) -> Unit)? = null

  private val hosts = WeakHashMap<Activity, SplitHost>()
  /** Meeting activities that React Native's host lifecycle was handed to. */
  private val handedOff = WeakHashMap<Activity, Boolean>()
  private var resumed: WeakReference<Activity>? = null

  fun configure(enabled: Boolean, dark: Boolean) {
    main.post {
      val changedTheme = this.dark != dark
      this.dark = dark
      if (!enabled) {
        if (!this.enabled) return@post
        this.enabled = false
        badge = false
        val wasOpen = open
        open = false
        hosts.keys.toList().forEach { detach(it) }
        if (wasOpen) onToggle?.invoke(false)
        return@post
      }
      this.enabled = true
      if (changedTheme) hosts.values.forEach { it.applyTheme() }
      val activity = resumed?.get()
      if (activity != null && isMeeting(activity) && !activity.isFinishing) {
        attach(activity)
        handOff(activity)
      }
    }
  }

  fun setBadge(show: Boolean) {
    main.post {
      if (badge == show) return@post
      badge = show
      hosts.values.forEach { it.renderBadge(pulse = show) }
    }
  }

  fun setOpen(next: Boolean) {
    main.post { applyOpen(next) }
  }

  internal fun applyOpen(next: Boolean) {
    if (!enabled && next) return
    if (open == next) return
    open = next
    hosts.values.forEach { it.renderOpen(animated = true) }
    onToggle?.invoke(next)
  }

  fun isMeeting(activity: Activity): Boolean {
    if (activity.javaClass.name.contains("Pip")) return false
    var cls: Class<*>? = activity.javaClass
    while (cls != null && cls != Activity::class.java) {
      if (cls.name in MEETING_CLASSES) return true
      cls = cls.superclass
    }
    return false
  }

  fun onResumed(activity: Activity) {
    resumed = WeakReference(activity)
    if (!enabled || !isMeeting(activity)) return
    runCatching { attach(activity) }.onFailure { Log.w(TAG, "attach failed", it) }
    handOff(activity)
  }

  fun onPaused(activity: Activity) {
    if (resumed?.get() === activity) resumed = null
    if (handedOff.remove(activity) == null) return
    val host = reactHost(activity) ?: return
    // Hand React Native back: the app's own activity resumes it when it comes to the front.
    if (host.currentReactContext?.currentActivity === activity) {
      runCatching { host.onHostPause(activity) }.onFailure { Log.w(TAG, "onHostPause failed", it) }
    }
  }

  fun onDestroyed(activity: Activity) {
    handedOff.remove(activity)
    detach(activity)
  }

  private fun handOff(activity: Activity) {
    if (handedOff.containsKey(activity)) return
    val host = reactHost(activity) ?: return
    runCatching {
      host.onHostResume(activity)
      handedOff[activity] = true
    }.onFailure { Log.w(TAG, "onHostResume failed", it) }
  }

  private fun attach(activity: Activity) {
    val existing = hosts[activity]
    if (existing != null) {
      existing.refresh()
      return
    }
    val host = SplitHost(activity)
    if (host.install()) hosts[activity] = host
  }

  private fun detach(activity: Activity) {
    hosts.remove(activity)?.let { runCatching { it.uninstall() } }
  }

  internal fun reactHost(activity: Activity): ReactHost? =
    runCatching { (activity.application as? ReactApplication)?.reactHost }.getOrNull()
}

/** GIFS palette (src/theme/tokens.ts). */
private class SplitPalette(dark: Boolean) {
  val card = Color.parseColor(if (dark) "#211a29" else "#ffffff")
  val border = Color.parseColor(if (dark) "#352b40" else "#e5dce9")
  val primary = Color.parseColor(if (dark) "#b49cf0" else "#6a52a3")
  val primaryForeground = Color.parseColor(if (dark) "#17121d" else "#ffffff")
  val mutedForeground = Color.parseColor(if (dark) "#b3a8bd" else "#685e72")
  val accent = Color.parseColor(if (dark) "#f59a5e" else "#ef8746")
}

/** The floating button, the divider and the panel added to one Zoom meeting activity. */
private class SplitHost(private val activity: Activity) {
  private val content: FrameLayout? = activity.findViewById(android.R.id.content)
  private val density = activity.resources.displayMetrics.density
  private fun dp(value: Int) = (value * density).toInt()

  private var surface: ReactSurface? = null
  /** Zoom's own views in the meeting screen, with the bottom margin they had before. */
  private val zoomMargins = WeakHashMap<View, Int>()
  private var originalCallback: Window.Callback? = null
  private var proxyCallback: Window.Callback? = null
  private var closing = false
  private val layoutListener = ViewTreeObserver.OnGlobalLayoutListener { relayout() }

  // Floating button: [icon] Class Activities, with a notification dot.
  private val icon = ImageView(activity).apply {
    setImageResource(R.drawable.gifs_ic_class_activities)
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }
  private val label = TextView(activity).apply {
    text = LABEL
    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
    setTypeface(typeface, Typeface.BOLD)
    maxLines = 1
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }
  private val pill = LinearLayout(activity).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
    setPadding(dp(12), dp(8), dp(14), dp(8))
    minimumHeight = dp(40)
    elevation = dp(6).toFloat()
    addView(icon, LinearLayout.LayoutParams(dp(18), dp(18)))
    addView(label, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(6) })
  }
  private val dot = View(activity).apply { elevation = dp(7).toFloat() }
  private val button = FrameLayout(activity).apply {
    clipChildren = false
    clipToPadding = false
    isClickable = true
    isFocusable = true
    addView(pill, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
      topMargin = dp(4)
      marginEnd = dp(4)
    })
    addView(dot, FrameLayout.LayoutParams(dp(12), dp(12), Gravity.TOP or Gravity.END))
    setOnClickListener { ClassActivities.applyOpen(true) }
  }

  // Panel: divider (grabber + collapse) above the React Native surface.
  private val divider = View(activity)
  private val grabber = View(activity).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }
  private val collapse = ImageView(activity).apply {
    setImageResource(R.drawable.gifs_ic_collapse)
    setPadding(dp(8), dp(4), dp(8), dp(4))
    contentDescription = "Collapse Class Activities"
    isClickable = true
    isFocusable = true
    setOnClickListener { ClassActivities.applyOpen(false) }
  }
  private val handle = FrameLayout(activity).apply {
    contentDescription = "Resize Class Activities. Drag up or down."
    addView(divider, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1), Gravity.TOP))
    addView(grabber, FrameLayout.LayoutParams(dp(40), dp(5), Gravity.CENTER))
    addView(collapse, FrameLayout.LayoutParams(dp(44), ViewGroup.LayoutParams.MATCH_PARENT, Gravity.END or Gravity.CENTER_VERTICAL))
  }
  private val surfaceFrame = FrameLayout(activity)
  private val panel = LinearLayout(activity).apply {
    orientation = LinearLayout.VERTICAL
    isClickable = true // touches on the panel never reach the meeting
    visibility = View.GONE
    elevation = dp(8).toFloat()
    addView(handle, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(HANDLE_DP)))
    addView(surfaceFrame, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
  }

  fun install(): Boolean {
    val root = content ?: return false
    root.addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, Gravity.BOTTOM))
    root.addView(button, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.END).apply {
      // Right edge, above Zoom's bottom toolbar: clear of the controls and the speaker's face.
      marginEnd = dp(8)
      bottomMargin = dp(BUTTON_BOTTOM_DP)
    })
    root.viewTreeObserver.addOnGlobalLayoutListener(layoutListener)
    installDrag()
    installKeyboardTracking()
    installBackKey()
    applyTheme()
    renderBadge(pulse = false)
    renderOpen(animated = false)
    return true
  }

  fun uninstall() {
    content?.viewTreeObserver?.removeOnGlobalLayoutListener(layoutListener)
    uninstallBackKey()
    stopSurface()
    (panel.parent as? ViewGroup)?.removeView(panel)
    (button.parent as? ViewGroup)?.removeView(button)
    setZoomBottom(0)
    zoomMargins.clear()
  }

  /** Zoom may add views later: keep ours on top of its views (the watermark sits above all). */
  fun refresh() {
    content?.let { root ->
      if (button.parent === root) button.bringToFront()
      if (panel.parent === root) panel.bringToFront()
    }
    renderOpen(animated = false)
  }

  fun applyTheme() {
    val p = SplitPalette(ClassActivities.dark)
    pill.background = GradientDrawable().apply {
      cornerRadius = dp(20).toFloat()
      setColor(p.primary)
    }
    icon.imageTintList = ColorStateList.valueOf(p.primaryForeground)
    label.setTextColor(p.primaryForeground)
    dot.background = GradientDrawable().apply {
      shape = GradientDrawable.OVAL
      setColor(p.accent)
      setStroke(dp(2), p.card)
    }
    panel.setBackgroundColor(p.card)
    handle.setBackgroundColor(p.card)
    divider.setBackgroundColor(p.border)
    grabber.background = GradientDrawable().apply {
      cornerRadius = dp(3).toFloat()
      setColor(p.mutedForeground)
      alpha = 0x80
    }
    collapse.imageTintList = ColorStateList.valueOf(p.mutedForeground)
  }

  fun renderBadge(pulse: Boolean) {
    val show = ClassActivities.badge
    dot.visibility = if (show) View.VISIBLE else View.GONE
    button.contentDescription = if (show) "$LABEL, new activity" else LABEL
    if (pulse && show && button.visibility == View.VISIBLE) {
      pill.animate().cancel()
      pill.scaleX = 1f
      pill.scaleY = 1f
      pill.animate().scaleX(1.1f).scaleY(1.1f).setDuration(180).withEndAction {
        pill.animate().scaleX(1f).scaleY(1f).setDuration(180).start()
      }.start()
    }
  }

  fun renderOpen(animated: Boolean) {
    val open = ClassActivities.open
    if (open) {
      closing = false

      ensureSurface()
      panel.animate().cancel()
      panel.visibility = View.VISIBLE
      button.visibility = View.GONE
      relayout()
      if (animated) {
        panel.post {
          panel.translationY = panel.height.toFloat()
          panel.animate().translationY(0f).setDuration(ANIM_MS).setInterpolator(DecelerateInterpolator()).setListener(null).start()
        }
      } else {
        panel.translationY = 0f
      }
    } else {
      // The meeting is full screen again at once; the panel slides away over it.
      setZoomBottom(0)
      hideKeyboard()
      button.alpha = 0f
      button.visibility = View.VISIBLE
      button.animate().alpha(1f).setDuration(ANIM_MS).start()
      if (animated && panel.visibility == View.VISIBLE && panel.height > 0) {
        closing = true
        panel.animate().cancel()
        panel.animate().translationY(panel.height.toFloat()).setDuration(ANIM_MS).setListener(object : AnimatorListenerAdapter() {
          override fun onAnimationEnd(animation: Animator) {
            panel.animate().setListener(null)
            if (!ClassActivities.open) panel.visibility = View.GONE
            closing = false
          }
        }).start()
      } else {
        panel.visibility = View.GONE
      }
    }
  }

  /** Sizes the panel and gives Zoom's meeting the rest of the screen. */
  fun relayout() {
    val root = content ?: return
    val height = root.height
    if (height <= 0) return
    if (!ClassActivities.open) {
      if (!closing) setZoomBottom(0)
      return
    }
    // Keyboard / navigation bar over the bottom of the screen: lift the panel above it.
    val obstruct = bottomObstruction(root)
    val usable = (height - obstruct).coerceAtLeast(0)
    val maxBody = (usable - dp(MIN_MEETING_DP)).coerceAtLeast(dp(MIN_PANEL_KEYBOARD_DP))
    val minBody = dp(MIN_PANEL_DP).coerceAtMost(maxBody)
    val body = (usable * ClassActivities.fraction).toInt().coerceIn(minBody, maxBody)
    val total = (body + obstruct).coerceAtMost(height)
    val lp = panel.layoutParams as? FrameLayout.LayoutParams ?: return
    if (lp.height != total) {
      lp.height = total
      panel.layoutParams = lp
    }
    if (panel.paddingBottom != obstruct) panel.setPadding(0, 0, 0, obstruct)
    setZoomBottom(total)
  }

  private fun setZoomBottom(px: Int) {
    val root = content ?: return
    for (i in 0 until root.childCount) {
      val child = root.getChildAt(i)
      if (child === panel || child === button) continue
      val lp = child.layoutParams as? ViewGroup.MarginLayoutParams ?: continue
      val base = zoomMargins.getOrPut(child) { lp.bottomMargin }
      val target = base + px
      if (lp.bottomMargin != target) {
        lp.bottomMargin = target
        child.layoutParams = lp
      }
    }
  }

  private fun bottomObstruction(root: View): Int {
    val insets = root.rootWindowInsets ?: return 0
    val bottom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      insets.getInsets(WindowInsets.Type.ime() or WindowInsets.Type.navigationBars()).bottom
    } else {
      @Suppress("DEPRECATION")
      insets.systemWindowInsetBottom
    }
    val location = IntArray(2)
    root.getLocationInWindow(location)
    val visibleBottom = root.rootView.height - bottom
    return (location[1] + root.height - visibleBottom).coerceAtLeast(0)
  }

  /** Divider: drag to resize; the meeting follows. */
  private fun installDrag() {
    var startY = 0f
    var startBody = 0
    handle.setOnTouchListener { view, event ->
      val root = content ?: return@setOnTouchListener false
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startY = event.rawY
          startBody = panel.height - panel.paddingBottom
          view.parent?.requestDisallowInterceptTouchEvent(true)
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val usable = (root.height - bottomObstruction(root)).coerceAtLeast(1)
          val body = startBody + (startY - event.rawY)
          ClassActivities.fraction = (body / usable).coerceIn(MIN_FRACTION, MAX_FRACTION)
          relayout()
          true
        }
        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
          view.parent?.requestDisallowInterceptTouchEvent(false)
          if (event.actionMasked == MotionEvent.ACTION_UP && kotlin.math.abs(event.rawY - startY) < dp(4)) view.performClick()
          true
        }
        else -> false
      }
    }
  }

  /**
   * Back collapses the open panel. Zoom's meeting screen handles Back itself (it minimises the
   * meeting and sends the task to the background) before any OnBackPressedCallback, so the key
   * is taken at the window: a proxy of the window's callback that passes everything else on.
   */
  private fun installBackKey() {
    val window = activity.window ?: return
    val original = window.callback ?: return
    val proxy = Proxy.newProxyInstance(Window.Callback::class.java.classLoader, arrayOf(Window.Callback::class.java)) { _, method, args ->
      val event = args?.firstOrNull() as? KeyEvent
      if (method.name == "dispatchKeyEvent" && event != null && event.keyCode == KeyEvent.KEYCODE_BACK && ClassActivities.open && !keyboardVisible()) {
        if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) ClassActivities.applyOpen(false)
        true
      } else {
        try {
          if (args == null) method.invoke(original) else method.invoke(original, *args)
        } catch (e: InvocationTargetException) {
          throw e.targetException ?: e
        }
      }
    } as Window.Callback
    window.callback = proxy
    originalCallback = original
    proxyCallback = proxy
  }

  private fun uninstallBackKey() {
    val window = activity.window
    // Only if nobody wrapped the callback after us.
    if (window != null && proxyCallback != null && window.callback === proxyCallback) window.callback = originalCallback
    originalCallback = null
    proxyCallback = null
  }

  /** The first Back with the keyboard up only closes the keyboard (the system does that). */
  private fun keyboardVisible(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
    return panel.rootWindowInsets?.isVisible(WindowInsets.Type.ime()) == true
  }

  /** The keyboard can open without the window resizing (edge-to-edge): follow it. */
  private fun installKeyboardTracking() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    panel.setWindowInsetsAnimationCallback(object : WindowInsetsAnimation.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
      override fun onProgress(insets: WindowInsets, running: MutableList<WindowInsetsAnimation>): WindowInsets {
        relayout()
        return insets
      }

      override fun onEnd(animation: WindowInsetsAnimation) {
        relayout()
      }
    })
  }

  private fun hideKeyboard() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      runCatching { panel.windowInsetsController?.hide(WindowInsets.Type.ime()) }
    }
    panel.findFocus()?.clearFocus()
  }

  private fun ensureSurface() {
    if (surface != null) return
    val host = ClassActivities.reactHost(activity) ?: return
    runCatching {
      val created = host.createSurface(activity, ClassActivities.SURFACE_NAME, Bundle())
      val view = created.view ?: return
      surfaceFrame.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      created.start()
      surface = created
    }.onFailure { Log.w("GifsClassActivities", "surface failed", it) }
  }

  private fun stopSurface() {
    val current = surface ?: return
    surface = null
    runCatching { current.stop() }
    runCatching { current.detach() }
    current.view?.let { (it.parent as? ViewGroup)?.removeView(it) }
  }

  companion object {
    const val LABEL = "Class Activities"
    const val HANDLE_DP = 28
    const val BUTTON_BOTTOM_DP = 132
    const val MIN_MEETING_DP = 160
    const val MIN_PANEL_DP = 220
    const val MIN_PANEL_KEYBOARD_DP = 140
    const val MIN_FRACTION = 0.25f
    const val MAX_FRACTION = 0.75f
    const val ANIM_MS = 220L
  }
}
