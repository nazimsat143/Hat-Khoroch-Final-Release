package com.hatkhoroch.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;

/**
 * Foreground Service that renders the draggable mini countdown overlay card
 * over external YouTube / Facebook Android apps for Hat Khoroch User App (com.hatkhoroch.app).
 *
 * Security & Integrity Rules:
 * - Never awards points or modifies wallet balances locally.
 * - Always reports playbackVerified=false for external app overlay timers.
 * - Uses monotonic SystemClock.elapsedRealtime() and shuts down cleanly on close/task-remove/error.
 */
public class WatchOverlayService extends Service {
  public static final String EXTRA_SESSION_ID = "sessionId";
  public static final String EXTRA_APP_NAME = "appName";
  public static final String EXTRA_TOTAL_SECONDS = "totalSeconds";
  public static final String EXTRA_REWARD_POINTS = "rewardPoints";
  public static final String EXTRA_PLATFORM = "platform";

  private static final String CHANNEL_ID = "hatkhoroch_watch_overlay";
  private static final int NOTIFICATION_ID = 7081;

  private static volatile boolean isActive = false;
  private static volatile String activeSessionId = "";
  private static volatile int activeElapsed = 0;
  private static volatile int activeRemaining = 0;
  private static volatile int activeRewardPoints = 0;
  private static volatile boolean activeCompleted = false;
  private static volatile boolean isExpandingToApp = false;
  private static volatile long activeEndElapsedMs = 0L;
  private static volatile int savedX = -1;
  private static volatile int savedY = -1;

  private WindowManager windowManager;
  private View overlayView;
  private RingView ringView;
  private TextView secondsLabel;
  private Handler handler;
  private Runnable tickRunnable;

  private String sessionId = "";
  private int totalSeconds = 30;
  private int remainingSeconds = 30;
  private int rewardPoints = 0;
  private String appName = "হাত খরচ";
  private String platform = "YouTube";

  public static boolean isServiceActive() {
    return isActive;
  }

  private static void resetStaticState() {
    isActive = false;
    isExpandingToApp = false;
    activeSessionId = "";
    activeElapsed = 0;
    activeRemaining = 0;
    activeRewardPoints = 0;
    activeCompleted = false;
    activeEndElapsedMs = 0L;
  }

  public static String getCurrentStatusJson() {
    String escapedId = activeSessionId == null ? "" : activeSessionId.replace("\\", "\\\\").replace("\"", "\\\"");
    return "{\"active\":" + isActive
        + ",\"sessionId\":\"" + escapedId + "\""
        + ",\"elapsedSeconds\":" + activeElapsed
        + ",\"remainingSeconds\":" + activeRemaining
        + ",\"rewardPoints\":" + activeRewardPoints
        + ",\"completed\":" + activeCompleted
        + ",\"playbackVerified\":false"
        + ",\"timerSource\":\"native_overlay_elapsed\"}";
  }

  public static void cancelFromHostReturn(Context ctx) {
    if (!isActive || activeCompleted) return;
    if (isExpandingToApp) {
      isExpandingToApp = false;
      return;
    }
    String cancelledSession = activeSessionId;
    resetStaticState();
    WatchOverlayBridge.dispatchWatchCancelledEvent(cancelledSession, "returned_to_app_early");
    if (ctx != null) {
      try {
        ctx.stopService(new Intent(ctx, WatchOverlayService.class));
      } catch (Exception ignored) {
      }
    }
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  private boolean canDrawOverlaySafely() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true;
    }
    try {
      return Settings.canDrawOverlays(this);
    } catch (Exception e) {
      return false;
    }
  }

  private boolean startForegroundSafely(Notification notification) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(
            NOTIFICATION_ID,
            notification,
            android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
        );
      } else {
        startForeground(NOTIFICATION_ID, notification);
      }
      return true;
    } catch (Exception e) {
      try {
        startForeground(NOTIFICATION_ID, notification);
        return true;
      } catch (Exception ignored) {
        return false;
      }
    }
  }

  private void stopForegroundSafely() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE);
      } else {
        stopForeground(true);
      }
    } catch (Exception ignored) {
    }
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    createNotificationChannel();
    Notification initialNotification = buildOverlayNotification(
        appName + " • Watch Overlay",
        "ওভারলে সেশন প্রস্তুত হচ্ছে..."
    );

    if (intent == null) {
      startForegroundSafely(initialNotification);
      stopForegroundSafely();
      resetStaticState();
      stopSelf();
      return START_NOT_STICKY;
    }

    if (handler != null) {
      handler.removeCallbacksAndMessages(null);
    }

    sessionId = intent.getStringExtra(EXTRA_SESSION_ID);
    if (sessionId == null) sessionId = "";
    appName = intent.getStringExtra(EXTRA_APP_NAME);
    if (appName == null || appName.isEmpty()) appName = "হাত খরচ";
    platform = intent.getStringExtra(EXTRA_PLATFORM);
    if (platform == null || platform.isEmpty()) platform = "YouTube";
    totalSeconds = Math.max(5, intent.getIntExtra(EXTRA_TOTAL_SECONDS, 30));
    remainingSeconds = totalSeconds;
    rewardPoints = Math.max(0, intent.getIntExtra(EXTRA_REWARD_POINTS, 0));

    Notification activeNotification = buildOverlayNotification(
        appName + " • " + platform + " Overlay",
        "Watching · +" + rewardPoints + " pts (" + remainingSeconds + "s বাকি • বাইরের প্লেব্যাক আলাদাভাবে যাচাই হয় না)"
    );

    if (!startForegroundSafely(activeNotification)) {
      resetStaticState();
      WatchOverlayBridge.dispatchWatchCancelledEvent(sessionId, "foreground_service_blocked");
      stopSelf();
      return START_NOT_STICKY;
    }

    if (sessionId.trim().isEmpty() || !canDrawOverlaySafely()) {
      String reason = !canDrawOverlaySafely() ? "overlay_permission_required" : "invalid_session";
      resetStaticState();
      WatchOverlayBridge.dispatchWatchCancelledEvent(sessionId, reason);
      stopForegroundSafely();
      stopSelf();
      return START_NOT_STICKY;
    }

    isActive = true;
    isExpandingToApp = false;
    activeSessionId = sessionId;
    activeElapsed = 0;
    activeRemaining = totalSeconds;
    activeRewardPoints = rewardPoints;
    activeCompleted = false;
    activeEndElapsedMs = SystemClock.elapsedRealtime() + (totalSeconds * 1000L);

    if (!showFloatingCard()) {
      resetStaticState();
      WatchOverlayBridge.dispatchWatchCancelledEvent(sessionId, "overlay_window_failed");
      stopForegroundSafely();
      stopSelf();
      return START_NOT_STICKY;
    }

    startCountdown();
    return START_NOT_STICKY;
  }

  private Notification buildOverlayNotification(String title, String text) {
    PendingIntent contentPendingIntent = null;
    try {
      Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
      if (launchIntent != null) {
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            : PendingIntent.FLAG_UPDATE_CURRENT;
        contentPendingIntent = PendingIntent.getActivity(this, NOTIFICATION_ID, launchIntent, pendingFlags);
      }
    } catch (Exception ignored) {
    }

    NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
        .setContentTitle(title)
        .setContentText(text)
        .setSmallIcon(android.R.drawable.ic_media_play)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_LOW);
    if (contentPendingIntent != null) {
      builder.setContentIntent(contentPendingIntent);
    }
    return builder.build();
  }

  private void createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      try {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Hat Khoroch Watch Overlay",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Shows active Watch & Earn floating overlay timer while watching videos.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
          manager.createNotificationChannel(channel);
        }
      } catch (Exception ignored) {
      }
    }
  }

  private int dp(int value) {
    return Math.round(TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value,
        getResources().getDisplayMetrics()
    ));
  }

  private void closeOverlayFromUserAction() {
    String closedSession = sessionId;
    if (handler != null) {
      handler.removeCallbacksAndMessages(null);
    }
    resetStaticState();
    removeFloatingCard();
    WatchOverlayBridge.dispatchWatchCancelledEvent(closedSession, "overlay_closed_by_user");
    stopForegroundSafely();
    stopSelf();
  }

  private boolean showFloatingCard() {
    removeFloatingCard();
    windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
    if (windowManager == null) return false;

    int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        : WindowManager.LayoutParams.TYPE_PHONE;

    final WindowManager.LayoutParams params = new WindowManager.LayoutParams(
        dp(220),
        WindowManager.LayoutParams.WRAP_CONTENT,
        layoutType,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
        PixelFormat.TRANSLUCENT
    );
    params.gravity = Gravity.BOTTOM | Gravity.END;
    params.x = savedX >= 0 ? savedX : dp(14);
    params.y = savedY >= 0 ? savedY : dp(96);

    LinearLayout card = new LinearLayout(this);
    card.setOrientation(LinearLayout.VERTICAL);
    card.setPadding(dp(12), dp(10), dp(12), dp(10));
    GradientDrawable cardBg = new GradientDrawable();
    cardBg.setColor(Color.parseColor("#EB0C1018"));
    cardBg.setCornerRadius(dp(16));
    cardBg.setStroke(dp(1), Color.parseColor("#38FFFFFF"));
    card.setBackground(cardBg);

    // Header Row: App Icon + App Name + Reward Badge + Close (✕) Button
    LinearLayout header = new LinearLayout(this);
    header.setOrientation(LinearLayout.HORIZONTAL);
    header.setGravity(Gravity.CENTER_VERTICAL);

    try {
      android.widget.ImageView iconIv = new android.widget.ImageView(this);
      iconIv.setImageDrawable(getPackageManager().getApplicationIcon(getPackageName()));
      LinearLayout.LayoutParams appIconLp = new LinearLayout.LayoutParams(dp(18), dp(18));
      appIconLp.rightMargin = dp(6);
      header.addView(iconIv, appIconLp);
    } catch (Exception ignored) {
    }

    TextView titleTv = new TextView(this);
    titleTv.setText(appName);
    titleTv.setTextColor(Color.WHITE);
    titleTv.setTextSize(11);
    titleTv.setTypeface(null, Typeface.BOLD);
    LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
    header.addView(titleTv, titleLp);

    TextView rewardTv = new TextView(this);
    rewardTv.setText("+" + rewardPoints + " pts");
    rewardTv.setTextColor(Color.parseColor("#FCD34D"));
    rewardTv.setTextSize(10);
    rewardTv.setTypeface(null, Typeface.BOLD);
    rewardTv.setPadding(dp(6), dp(3), dp(6), dp(3));
    GradientDrawable rewardBg = new GradientDrawable();
    rewardBg.setColor(Color.parseColor("#2EF59E0B"));
    rewardBg.setCornerRadius(dp(99));
    rewardBg.setStroke(dp(1), Color.parseColor("#99F59E0B"));
    rewardTv.setBackground(rewardBg);
    LinearLayout.LayoutParams rewardLp = new LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
    );
    rewardLp.rightMargin = dp(6);
    header.addView(rewardTv, rewardLp);

    TextView closeBtn = new TextView(this);
    closeBtn.setText("✕");
    closeBtn.setContentDescription("ওভারলে বন্ধ করুন");
    closeBtn.setTextColor(Color.parseColor("#E2E8F0"));
    closeBtn.setTextSize(11);
    closeBtn.setTypeface(null, Typeface.BOLD);
    closeBtn.setGravity(Gravity.CENTER);
    GradientDrawable closeBg = new GradientDrawable();
    closeBg.setShape(GradientDrawable.OVAL);
    closeBg.setColor(Color.parseColor("#33FFFFFF"));
    closeBg.setStroke(dp(1), Color.parseColor("#4DFFFFFF"));
    closeBtn.setBackground(closeBg);
    LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(dp(22), dp(22));
    closeBtn.setOnClickListener(v -> closeOverlayFromUserAction());
    header.addView(closeBtn, closeLp);

    card.addView(header);

    // TIME LEFT caption + Circular Progress Ring + Center Seconds
    TextView timeLeftCaption = new TextView(this);
    timeLeftCaption.setText("TIME LEFT");
    timeLeftCaption.setTextColor(Color.parseColor("#94A3B8"));
    timeLeftCaption.setTextSize(9);
    timeLeftCaption.setTypeface(null, Typeface.BOLD);
    timeLeftCaption.setGravity(Gravity.CENTER);
    timeLeftCaption.setPadding(0, dp(6), 0, dp(2));
    card.addView(timeLeftCaption);

    LinearLayout ringWrapper = new LinearLayout(this);
    ringWrapper.setGravity(Gravity.CENTER);
    ringWrapper.setPadding(0, dp(2), 0, dp(8));

    android.widget.FrameLayout ringBox = new android.widget.FrameLayout(this);
    LinearLayout.LayoutParams boxLp = new LinearLayout.LayoutParams(dp(56), dp(56));
    ringView = new RingView(this);
    ringView.setArcColor("Facebook".equalsIgnoreCase(platform) ? "#1877F2" : "#EF4444");
    ringBox.addView(ringView, new android.widget.FrameLayout.LayoutParams(dp(56), dp(56)));

    secondsLabel = new TextView(this);
    secondsLabel.setText(remainingSeconds + "s");
    secondsLabel.setTextColor(Color.WHITE);
    secondsLabel.setTextSize(13);
    secondsLabel.setTypeface(null, Typeface.BOLD);
    secondsLabel.setGravity(Gravity.CENTER);
    ringBox.addView(secondsLabel, new android.widget.FrameLayout.LayoutParams(
        android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
        android.widget.FrameLayout.LayoutParams.MATCH_PARENT
    ));
    ringWrapper.addView(ringBox, boxLp);
    card.addView(ringWrapper);

    // Status Pill: Watching · Earning +X Points
    LinearLayout statusPill = new LinearLayout(this);
    statusPill.setOrientation(LinearLayout.HORIZONTAL);
    statusPill.setGravity(Gravity.CENTER);
    statusPill.setPadding(dp(8), dp(4), dp(8), dp(4));
    GradientDrawable statusBg = new GradientDrawable();
    statusBg.setColor(Color.parseColor("#FF161D2B"));
    statusBg.setCornerRadius(dp(99));
    statusBg.setStroke(dp(1), Color.parseColor("#24FFFFFF"));
    statusPill.setBackground(statusBg);

    View statusDot = new View(this);
    GradientDrawable dotBg = new GradientDrawable();
    dotBg.setShape(GradientDrawable.OVAL);
    dotBg.setColor(Color.parseColor("Facebook".equalsIgnoreCase(platform) ? "#38BDF8" : "#EF4444"));
    statusDot.setBackground(dotBg);
    LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(6), dp(6));
    dotLp.rightMargin = dp(5);
    statusPill.addView(statusDot, dotLp);

    TextView statusTv = new TextView(this);
    statusTv.setText("Watching · Earning +" + rewardPoints + " Points");
    statusTv.setTextColor(Color.parseColor("#E2E8F0"));
    statusTv.setTextSize(9.5f);
    statusTv.setTypeface(null, Typeface.BOLD);
    statusPill.addView(statusTv);
    card.addView(statusPill);

    TextView hintTv = new TextView(this);
    hintTv.setText(platform + " ওভারলে (প্লেব্যাক আলাদাভাবে যাচাই হয় না)");
    hintTv.setTextColor(Color.parseColor("#94A3B8"));
    hintTv.setTextSize(8.5f);
    hintTv.setGravity(Gravity.CENTER);
    hintTv.setPadding(0, dp(4), 0, 0);
    card.addView(hintTv);

    // Bottom Action: Expand back to Hat Khoroch app
    LinearLayout expandBox = new LinearLayout(this);
    expandBox.setOrientation(LinearLayout.HORIZONTAL);
    expandBox.setGravity(Gravity.CENTER);
    expandBox.setPadding(dp(8), dp(7), dp(8), dp(7));
    LinearLayout.LayoutParams expandBoxLp = new LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.MATCH_PARENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
    );
    expandBoxLp.topMargin = dp(7);
    GradientDrawable expandBoxBg = new GradientDrawable();
    expandBoxBg.setColor(Color.parseColor("#26FFFFFF"));
    expandBoxBg.setCornerRadius(dp(8));
    expandBoxBg.setStroke(dp(1), Color.parseColor("#80FFFFFF"));
    expandBox.setBackground(expandBoxBg);

    TextView squareIcon = new TextView(this);
    squareIcon.setText("⛶");
    squareIcon.setTextColor(Color.WHITE);
    squareIcon.setTextSize(11);
    squareIcon.setGravity(Gravity.CENTER);
    squareIcon.setPadding(dp(5), dp(1), dp(5), dp(2));
    GradientDrawable iconBoxBg = new GradientDrawable();
    iconBoxBg.setColor(Color.parseColor("#80000000"));
    iconBoxBg.setCornerRadius(dp(4));
    iconBoxBg.setStroke(dp(1), Color.parseColor("#CCFFFFFF"));
    squareIcon.setBackground(iconBoxBg);
    LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT,
        LinearLayout.LayoutParams.WRAP_CONTENT
    );
    iconLp.rightMargin = dp(6);
    expandBox.addView(squareIcon, iconLp);

    TextView expandTv = new TextView(this);
    expandTv.setText("অ্যাপে ফিরুন");
    expandTv.setTextColor(Color.WHITE);
    expandTv.setTextSize(10.5f);
    expandTv.setTypeface(null, Typeface.BOLD);
    expandBox.addView(expandTv);

    expandBox.setOnClickListener(v -> {
      isExpandingToApp = true;
      WatchOverlayBridge.dispatchExpandAppEvent();
      WatchOverlayBridge.bringAppToForeground(WatchOverlayService.this);
      stopSelf();
    });

    card.addView(expandBox, expandBoxLp);

    final int screenWidth = getResources().getDisplayMetrics().widthPixels;
    final int screenHeight = getResources().getDisplayMetrics().heightPixels;

    // Drag anywhere in all 4 directions without hijacking close/expand taps
    card.setOnTouchListener(new View.OnTouchListener() {
      private int initialX, initialY;
      private float initialTouchX, initialTouchY;
      private boolean moved = false;

      @Override
      public boolean onTouch(View v, MotionEvent event) {
        switch (event.getActionMasked()) {
          case MotionEvent.ACTION_DOWN:
            initialX = params.x;
            initialY = params.y;
            initialTouchX = event.getRawX();
            initialTouchY = event.getRawY();
            moved = false;
            return true;
          case MotionEvent.ACTION_MOVE:
            int dx = (int) (initialTouchX - event.getRawX());
            int dy = (int) (initialTouchY - event.getRawY());
            if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
              moved = true;
            }
            int maxW = Math.max(0, screenWidth - v.getWidth() - dp(8));
            int maxH = Math.max(0, screenHeight - v.getHeight() - dp(16));
            params.x = Math.max(dp(8), Math.min(maxW, initialX + dx));
            params.y = Math.max(dp(16), Math.min(maxH, initialY + dy));
            savedX = params.x;
            savedY = params.y;
            if (windowManager != null && overlayView != null && overlayView.isAttachedToWindow()) {
              try {
                windowManager.updateViewLayout(overlayView, params);
              } catch (Exception ignored) {
              }
            }
            return true;
          case MotionEvent.ACTION_UP:
            if (!moved) {
              isExpandingToApp = true;
              WatchOverlayBridge.dispatchExpandAppEvent();
              WatchOverlayBridge.bringAppToForeground(WatchOverlayService.this);
              stopSelf();
            }
            return true;
        }
        return false;
      }
    });

    try {
      overlayView = card;
      windowManager.addView(overlayView, params);
      return true;
    } catch (Exception e) {
      overlayView = null;
      return false;
    }
  }

  private void startCountdown() {
    if (handler != null) {
      handler.removeCallbacksAndMessages(null);
    }
    final String expectedSessionId = sessionId;
    handler = new Handler(Looper.getMainLooper());
    tickRunnable = new Runnable() {
      @Override
      public void run() {
        if (!isActive || !expectedSessionId.equals(activeSessionId)) return;

        long nowElapsedMs = SystemClock.elapsedRealtime();
        long remainingMs = activeEndElapsedMs - nowElapsedMs;
        int nextRemaining = (int) Math.ceil(remainingMs / 1000.0);

        if (nextRemaining <= 0) {
          remainingSeconds = 0;
          activeElapsed = totalSeconds;
          activeRemaining = 0;
          activeCompleted = true;
          isActive = false;

          if (secondsLabel != null) secondsLabel.setText("0s");
          if (ringView != null) ringView.setProgress(1f);

          WatchOverlayBridge.dispatchWatchCompletedEvent(expectedSessionId, totalSeconds);
          WatchOverlayBridge.bringAppToForeground(WatchOverlayService.this);
          stopSelf();
          return;
        }

        remainingSeconds = Math.min(totalSeconds, nextRemaining);
        activeElapsed = Math.max(0, totalSeconds - remainingSeconds);
        activeRemaining = remainingSeconds;

        if (secondsLabel != null) secondsLabel.setText(remainingSeconds + "s");
        if (ringView != null) {
          float progress = (float) activeElapsed / Math.max(1, totalSeconds);
          ringView.setProgress(progress);
        }

        if (handler != null) {
          handler.postDelayed(this, 400);
        }
      }
    };
    handler.postDelayed(tickRunnable, 400);
  }

  private void removeFloatingCard() {
    if (overlayView != null) {
      try {
        overlayView.setOnTouchListener(null);
      } catch (Exception ignored) {
      }
      if (windowManager != null) {
        try {
          windowManager.removeViewImmediate(overlayView);
        } catch (Exception e) {
          try {
            windowManager.removeView(overlayView);
          } catch (Exception ignored) {
          }
        }
      }
      overlayView = null;
    }
    ringView = null;
    secondsLabel = null;
  }

  @Override
  public void onTaskRemoved(Intent rootIntent) {
    String stoppedSession = activeSessionId;
    resetStaticState();
    removeFloatingCard();
    WatchOverlayBridge.dispatchWatchCancelledEvent(stoppedSession, "app_task_removed");
    stopForegroundSafely();
    stopSelf();
    super.onTaskRemoved(rootIntent);
  }

  @Override
  public void onDestroy() {
    if (!activeCompleted) {
      resetStaticState();
    } else {
      isActive = false;
      isExpandingToApp = false;
    }
    if (handler != null) {
      handler.removeCallbacksAndMessages(null);
      handler = null;
    }
    tickRunnable = null;
    removeFloatingCard();
    windowManager = null;
    stopForegroundSafely();
    super.onDestroy();
  }

  private static class RingView extends View {
    private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF oval = new RectF();
    private float progress = 0f;

    public RingView(Context context) {
      super(context);
      trackPaint.setStyle(Paint.Style.STROKE);
      trackPaint.setStrokeWidth(10f);
      trackPaint.setColor(Color.parseColor("#2A3447"));

      arcPaint.setStyle(Paint.Style.STROKE);
      arcPaint.setStrokeWidth(10f);
      arcPaint.setStrokeCap(Paint.Cap.ROUND);
      arcPaint.setColor(Color.parseColor("#EF4444"));
    }

    public void setArcColor(String hexColor) {
      try {
        arcPaint.setColor(Color.parseColor(hexColor));
      } catch (Exception ignored) {
      }
      invalidate();
    }

    public void setProgress(float progress) {
      this.progress = Math.max(0f, Math.min(1f, progress));
      invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
      super.onDraw(canvas);
      float pad = 10f;
      oval.set(pad, pad, getWidth() - pad, getHeight() - pad);
      canvas.drawArc(oval, 0, 360, false, trackPaint);
      canvas.drawArc(oval, -90, 360f * progress, false, arcPaint);
    }
  }
}
