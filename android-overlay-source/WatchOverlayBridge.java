package com.hatkhoroch.app;

import android.Manifest;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import java.lang.ref.WeakReference;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONObject;

/**
 * Native WebView JavascriptInterface Bridge for Hat Khoroch / Pocket Money User App (com.hatkhoroch.app).
 * Supports:
 * - Watch Overlay Service & permission diagnostics for YouTube / Facebook View Booster
 * - Reliable Android System Share Sheet & Direct Social Sharing (WhatsApp, Messenger, IMO, Telegram, Facebook)
 * - Reliable Clipboard Copy/Read inside WebView
 * - External Browser / APK Download Launcher
 * - Cold-start & Warm-start Deep Link delivery to WebView
 * - Host app resume notifications for server-side Watch Session sync
 */
public class WatchOverlayBridge {
  private final Context context;
  private final WebView webView;
  private static WeakReference<WebView> activeWebViewRef = new WeakReference<>(null);
  private static volatile String pendingDeepLinkUrl = "";

  public WatchOverlayBridge(Context context, WebView webView) {
    this.context = context.getApplicationContext();
    this.webView = webView;
    activeWebViewRef = new WeakReference<>(webView);
  }

  public static void clearActiveWebView(WebView target) {
    WebView current = activeWebViewRef.get();
    if (current == null || target == null || current == target) {
      activeWebViewRef.clear();
    }
  }

  private static void dispatchEventToWebView(final String js) {
    final WebView target = activeWebViewRef.get();
    if (target == null) return;
    new Handler(Looper.getMainLooper()).post(() -> {
      try {
        WebView latest = activeWebViewRef.get();
        if (latest != null) {
          latest.evaluateJavascript(js, null);
        }
      } catch (Exception ignored) {
      }
    });
  }

  public static void recordIncomingDeepLink(String rawUrl) {
    if (rawUrl == null || rawUrl.trim().isEmpty()) return;
    final String cleanUrl = rawUrl.trim();
    pendingDeepLinkUrl = cleanUrl;
    String escaped = JSONObject.quote(cleanUrl);
    dispatchEventToWebView(
        "window.dispatchEvent(new CustomEvent('hk-native-deep-link', { detail: { url: "
            + escaped
            + " } }));"
    );
  }

  @JavascriptInterface
  public String consumePendingDeepLinkUrl() {
    String url = pendingDeepLinkUrl;
    pendingDeepLinkUrl = "";
    return url != null ? url : "";
  }

  @JavascriptInterface
  public String getBridgeCapabilitiesJson() {
    try {
      JSONObject json = new JSONObject();
      json.put("overlaySupported", true);
      json.put("nativeShare", true);
      json.put("socialShare", true);
      json.put("externalUrl", true);
      json.put("mediaAppLaunch", true);
      json.put("clipboard", true);
      json.put("deepLinkBridge", true);
      json.put("downloadListener", true);
      json.put("overlayPermissionGranted", hasOverlayPermission());
      json.put("notificationPermissionGranted", hasNotificationPermission());
      return json.toString();
    } catch (Exception e) {
      return "{}";
    }
  }

  @JavascriptInterface
  public boolean copyToClipboard(String text) {
    try {
      ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
      if (cm == null) return false;
      ClipData clip = ClipData.newPlainText("Pocket Money", text != null ? text : "");
      cm.setPrimaryClip(clip);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public String readClipboardText() {
    try {
      ClipboardManager cm = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
      if (cm == null || !cm.hasPrimaryClip()) return "";
      ClipData clip = cm.getPrimaryClip();
      if (clip == null || clip.getItemCount() == 0) return "";
      CharSequence cs = clip.getItemAt(0).coerceToText(context);
      return cs != null ? cs.toString() : "";
    } catch (Exception e) {
      return "";
    }
  }

  private static final Set<String> TRUSTED_INTENT_PACKAGES = new HashSet<>(Arrays.asList(
      "com.google.android.youtube",
      "com.facebook.katana",
      "com.facebook.lite",
      "com.whatsapp",
      "com.whatsapp.w4b",
      "com.facebook.orca",
      "org.telegram.messenger",
      "org.thunderdog.challegram"
  ));

  private boolean isTrustedHttpUri(Uri uri) {
    if (uri == null) return false;
    String scheme = uri.getScheme();
    if (scheme == null) return false;
    String lower = scheme.toLowerCase(Locale.ROOT);
    return ("https".equals(lower) || "http".equals(lower))
        && uri.getHost() != null
        && !uri.getHost().trim().isEmpty();
  }

  private boolean isTrustedMediaHost(Uri uri, String platform) {
    if (!isTrustedHttpUri(uri)) return false;
    String host = uri.getHost().toLowerCase(Locale.ROOT);
    if (host.startsWith("www.")) {
      host = host.substring(4);
    }
    if ("YouTube".equalsIgnoreCase(platform)) {
      return "youtube.com".equals(host)
          || "m.youtube.com".equals(host)
          || "music.youtube.com".equals(host)
          || "youtu.be".equals(host);
    }
    if ("Facebook".equalsIgnoreCase(platform)) {
      return "facebook.com".equals(host)
          || "m.facebook.com".equals(host)
          || "mbasic.facebook.com".equals(host)
          || "web.facebook.com".equals(host)
          || "touch.facebook.com".equals(host)
          || "fb.watch".equals(host)
          || "fb.gg".equals(host)
          || "fb.com".equals(host);
    }
    return false;
  }

  private Uri upgradeToHttps(Uri uri) {
    if (uri == null) return null;
    String scheme = uri.getScheme();
    if ("http".equalsIgnoreCase(scheme)) {
      return uri.buildUpon().scheme("https").build();
    }
    return uri;
  }

  private String extractYouTubeId(Uri uri) {
    if (uri == null) return null;
    String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
    if (host.startsWith("www.")) host = host.substring(4);
    List<String> segs = uri.getPathSegments();
    String candidate = null;
    if ("youtu.be".equals(host)) {
      if (segs != null && !segs.isEmpty()) candidate = segs.get(0);
    } else if (host.endsWith("youtube.com")) {
      if ("/watch".equals(uri.getPath())) {
        candidate = uri.getQueryParameter("v");
      } else if (segs != null && segs.size() >= 2) {
        String first = segs.get(0);
        if ("shorts".equals(first) || "embed".equals(first) || "live".equals(first) || "v".equals(first)) {
          candidate = segs.get(1);
        }
      }
    }
    if (candidate != null && candidate.matches("^[a-zA-Z0-9_-]{11}$")) {
      return candidate;
    }
    return null;
  }

  @JavascriptInterface
  public boolean openExternalUrl(String rawUrl) {
    if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
    String cleanUrl = rawUrl.trim();
    try {
      if (cleanUrl.toLowerCase(Locale.ROOT).startsWith("intent://")) {
        Intent parsed = Intent.parseUri(cleanUrl, Intent.URI_INTENT_SCHEME);
        if (parsed == null) return false;
        parsed.setComponent(null);
        parsed.setSelector(null);
        parsed.addCategory(Intent.CATEGORY_BROWSABLE);
        parsed.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        String targetPkg = parsed.getPackage();
        if (targetPkg != null && !TRUSTED_INTENT_PACKAGES.contains(targetPkg)) {
          return false;
        }
        Uri dataUri = parsed.getData();
        if (dataUri != null && !isTrustedHttpUri(dataUri)) {
          return false;
        }
        if (tryStartActivity(parsed)) {
          return true;
        }
        String fallbackUrl = parsed.getStringExtra("browser_fallback_url");
        if (fallbackUrl != null && !fallbackUrl.trim().isEmpty()) {
          Uri fallbackUri = Uri.parse(fallbackUrl.trim());
          if (isTrustedHttpUri(fallbackUri)) {
            Intent fbIntent = new Intent(Intent.ACTION_VIEW, upgradeToHttps(fallbackUri));
            fbIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            fbIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            return tryStartActivity(fbIntent);
          }
        }
        return false;
      }

      Uri uri = Uri.parse(cleanUrl);
      String scheme = uri.getScheme();
      if (scheme == null) return false;
      String lower = scheme.toLowerCase(Locale.ROOT);
      if (!"https".equals(lower) && !"http".equals(lower) && !"mailto".equals(lower) && !"tel".equals(lower)) {
        return false;
      }
      Intent intent = new Intent(Intent.ACTION_VIEW, uri);
      intent.addCategory(Intent.CATEGORY_BROWSABLE);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      return tryStartActivity(intent);
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public boolean openMediaPlatformApp(String videoUrl, String platform) {
    return openTargetPlatformApp(videoUrl, platform);
  }

  @JavascriptInterface
  public boolean shareText(String title, String text) {
    if (text == null || text.trim().isEmpty()) return false;
    try {
      Intent sendIntent = new Intent(Intent.ACTION_SEND);
      sendIntent.setType("text/plain");
      if (title != null && !title.trim().isEmpty()) {
        sendIntent.putExtra(Intent.EXTRA_SUBJECT, title.trim());
      }
      sendIntent.putExtra(Intent.EXTRA_TEXT, text);
      Intent chooser = Intent.createChooser(
          sendIntent,
          (title != null && !title.trim().isEmpty()) ? title.trim() : "Pocket Money Share"
      );
      chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      return tryStartActivity(chooser);
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public String shareToApp(String platform, String text, String url) {
    String safePlatform = platform != null ? platform.trim().toLowerCase(Locale.ROOT) : "";
    String safeText = text != null ? text : "";
    String safeUrl = url != null ? url.trim() : "";

    if (!safeText.isEmpty()) {
      copyToClipboard(safeText);
    }

    PackageManager pm = context.getPackageManager();

    if ("whatsapp".equals(safePlatform)) {
      String[] pkgs = new String[] { "com.whatsapp", "com.whatsapp.w4b" };
      for (String pkg : pkgs) {
        if (isPackageInstalled(pm, pkg) && tryPackageTextShare(pkg, safeText)) {
          return "opened";
        }
      }
      if (!safeText.isEmpty() && openExternalUrl("https://wa.me/?text=" + Uri.encode(safeText))) {
        return "opened";
      }
      return shareText("Pocket Money — WhatsApp", safeText) ? "chooser" : "failed";
    }

    if ("messenger".equals(safePlatform)) {
      if (isPackageInstalled(pm, "com.facebook.orca")) {
        if (tryPackageTextShare("com.facebook.orca", safeText)) {
          return "opened";
        }
        if (!safeUrl.isEmpty()) {
          Intent mIntent = new Intent(
              Intent.ACTION_VIEW,
              Uri.parse("fb-messenger://share/?link=" + Uri.encode(safeUrl))
          );
          mIntent.setPackage("com.facebook.orca");
          mIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          if (tryStartActivity(mIntent)) {
            return "opened";
          }
        }
      }
      if (shareText("Pocket Money — Messenger", safeText)) {
        return "chooser";
      }
      if (!safeUrl.isEmpty() && openExternalUrl("https://www.facebook.com/sharer/sharer.php?u=" + Uri.encode(safeUrl))) {
        return "opened";
      }
      return "failed";
    }

    if ("imo".equals(safePlatform)) {
      String[] pkgs = new String[] {
        "com.imo.android.imoim",
        "com.imo.android.imoimhd",
        "com.imo.android.imoimbeta"
      };
      for (String pkg : pkgs) {
        if (isPackageInstalled(pm, pkg) && tryPackageTextShare(pkg, safeText)) {
          return "opened";
        }
      }
      return shareText("Pocket Money — IMO", safeText) ? "chooser" : "failed";
    }

    if ("telegram".equals(safePlatform)) {
      String[] pkgs = new String[] { "org.telegram.messenger", "org.thunderdog.challegram" };
      for (String pkg : pkgs) {
        if (isPackageInstalled(pm, pkg) && tryPackageTextShare(pkg, safeText)) {
          return "opened";
        }
      }
      if (!safeUrl.isEmpty() && openExternalUrl("https://t.me/share/url?url=" + Uri.encode(safeUrl) + "&text=" + Uri.encode(safeText))) {
        return "opened";
      }
      return shareText("Pocket Money — Telegram", safeText) ? "chooser" : "failed";
    }

    if ("facebook".equals(safePlatform)) {
      if (!safeUrl.isEmpty() && openExternalUrl("https://www.facebook.com/sharer/sharer.php?u=" + Uri.encode(safeUrl) + "&quote=" + Uri.encode(safeText))) {
        return "opened";
      }
      return shareText("Pocket Money — Facebook", safeText) ? "chooser" : "failed";
    }

    return shareText("Pocket Money Share", safeText) ? "chooser" : "failed";
  }

  private boolean tryPackageTextShare(String packageName, String text) {
    try {
      Intent intent = new Intent(Intent.ACTION_SEND);
      intent.setType("text/plain");
      intent.putExtra(Intent.EXTRA_TEXT, text);
      intent.setPackage(packageName);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      return tryStartActivity(intent);
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public boolean isOverlaySupported() {
    return true;
  }

  @JavascriptInterface
  public boolean hasOverlayPermission() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true;
    }
    try {
      return Settings.canDrawOverlays(context);
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public boolean hasNotificationPermission() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      return true;
    }
    try {
      return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
          == PackageManager.PERMISSION_GRANTED;
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public String getOverlayDiagnosticsJson() {
    try {
      JSONObject json = new JSONObject();
      json.put("sdkInt", Build.VERSION.SDK_INT);
      json.put("overlaySupported", true);
      json.put("overlayPermissionGranted", hasOverlayPermission());
      json.put("notificationPermissionGranted", hasNotificationPermission());
      json.put("serviceActive", WatchOverlayService.isServiceActive());
      return json.toString();
    } catch (Exception e) {
      return "{\"overlaySupported\":true,\"overlayPermissionGranted\":false}";
    }
  }

  @JavascriptInterface
  public boolean openAppSettings() {
    try {
      Intent intent = new Intent(
          Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.parse("package:" + context.getPackageName())
      );
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      return tryStartActivity(intent);
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public void requestOverlayPermission() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !hasOverlayPermission()) {
      Intent specific = new Intent(
          Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
          Uri.parse("package:" + context.getPackageName())
      );
      specific.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (tryStartActivity(specific)) {
        return;
      }

      Intent generic = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
      generic.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (tryStartActivity(generic)) {
        return;
      }

      openAppSettings();
    }
  }

  private String buildOverlayResultJson(boolean started, String reason) {
    try {
      JSONObject out = new JSONObject();
      out.put("started", started);
      if (reason != null && !reason.isEmpty()) {
        out.put("reason", reason);
      }
      return out.toString();
    } catch (Exception e) {
      return started ? "{\"started\":true}" : "{\"started\":false,\"reason\":\"json_error\"}";
    }
  }

  @JavascriptInterface
  public String startWatchOverlay(String payloadJson) {
    try {
      if (!hasOverlayPermission()) {
        return buildOverlayResultJson(false, "overlay_permission_required");
      }

      JSONObject json = new JSONObject(payloadJson != null ? payloadJson : "{}");
      String sessionId = json.optString("sessionId", "").trim();
      String videoUrl = json.optString("videoUrl", "").trim();
      String platform = json.optString("platform", "YouTube").trim();
      String appName = json.optString("appName", "হাত খরচ").trim();
      int totalSeconds = Math.max(5, json.optInt("totalSeconds", 30));
      int rewardPoints = Math.max(0, json.optInt("rewardPoints", 0));

      if (sessionId.isEmpty()) {
        return buildOverlayResultJson(false, "invalid_session");
      }

      boolean launched = openTargetPlatformApp(videoUrl, platform);
      if (!launched) {
        return buildOverlayResultJson(false, "target_app_launch_failed");
      }

      Intent serviceIntent = new Intent(context, WatchOverlayService.class);
      serviceIntent.putExtra(WatchOverlayService.EXTRA_SESSION_ID, sessionId);
      serviceIntent.putExtra(WatchOverlayService.EXTRA_APP_NAME, appName.isEmpty() ? "হাত খরচ" : appName);
      serviceIntent.putExtra(WatchOverlayService.EXTRA_TOTAL_SECONDS, totalSeconds);
      serviceIntent.putExtra(WatchOverlayService.EXTRA_REWARD_POINTS, rewardPoints);
      serviceIntent.putExtra(WatchOverlayService.EXTRA_PLATFORM, platform);

      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(serviceIntent);
        } else {
          context.startService(serviceIntent);
        }
      } catch (Exception svcErr) {
        return buildOverlayResultJson(false, "service_start_blocked");
      }

      return buildOverlayResultJson(true, null);
    } catch (Exception e) {
      return buildOverlayResultJson(false, e.getMessage() != null ? e.getMessage() : "overlay_start_failed");
    }
  }

  @JavascriptInterface
  public void stopWatchOverlay() {
    try {
      Intent serviceIntent = new Intent(context, WatchOverlayService.class);
      context.stopService(serviceIntent);
    } catch (Exception ignored) {
    }
  }

  @JavascriptInterface
  public String getWatchStatus() {
    return WatchOverlayService.getCurrentStatusJson();
  }

  public static void onHostAppResumed(Context ctx) {
    if (ctx == null) return;
    WatchOverlayService.cancelFromHostReturn(ctx);
    boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M;
    if (!overlayGranted) {
      try {
        overlayGranted = Settings.canDrawOverlays(ctx);
      } catch (Exception ignored) {
        overlayGranted = false;
      }
    }
    dispatchEventToWebView(
        "window.dispatchEvent(new CustomEvent('hk-native-app-resumed', { detail: { overlayPermission: "
            + overlayGranted
            + " } }));"
    );
  }

  private boolean openTargetPlatformApp(String videoUrl, String platform) {
    if (videoUrl == null || videoUrl.trim().isEmpty()) return false;
    Uri parsedUri = Uri.parse(videoUrl.trim());
    if (!isTrustedMediaHost(parsedUri, platform)) {
      return false;
    }
    Uri webUri = upgradeToHttps(parsedUri);
    PackageManager pm = context.getPackageManager();

    if ("YouTube".equalsIgnoreCase(platform)) {
      if (isPackageInstalled(pm, "com.google.android.youtube")) {
        Intent ytIntent = new Intent(Intent.ACTION_VIEW, webUri);
        ytIntent.addCategory(Intent.CATEGORY_BROWSABLE);
        ytIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        ytIntent.setPackage("com.google.android.youtube");
        if (tryStartActivity(ytIntent)) return true;

        String videoId = extractYouTubeId(webUri);
        if (videoId != null) {
          Intent ytSchemeIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("vnd.youtube:" + videoId));
          ytSchemeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
          ytSchemeIntent.setPackage("com.google.android.youtube");
          if (tryStartActivity(ytSchemeIntent)) return true;
        }
      }
    } else if ("Facebook".equalsIgnoreCase(platform)) {
      if (isPackageInstalled(pm, "com.facebook.katana")) {
        Intent fbDirect = new Intent(Intent.ACTION_VIEW, webUri);
        fbDirect.addCategory(Intent.CATEGORY_BROWSABLE);
        fbDirect.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fbDirect.setPackage("com.facebook.katana");
        if (tryStartActivity(fbDirect)) return true;

        Intent fbModal = new Intent(
            Intent.ACTION_VIEW,
            Uri.parse("fb://facewebmodal/f?href=" + Uri.encode(webUri.toString()))
        );
        fbModal.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fbModal.setPackage("com.facebook.katana");
        if (tryStartActivity(fbModal)) return true;
      }

      if (isPackageInstalled(pm, "com.facebook.lite")) {
        Intent fbLite = new Intent(Intent.ACTION_VIEW, webUri);
        fbLite.addCategory(Intent.CATEGORY_BROWSABLE);
        fbLite.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        fbLite.setPackage("com.facebook.lite");
        if (tryStartActivity(fbLite)) return true;
      }
    }

    Intent browserIntent = new Intent(Intent.ACTION_VIEW, webUri);
    browserIntent.addCategory(Intent.CATEGORY_BROWSABLE);
    browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    return tryStartActivity(browserIntent);
  }

  private boolean tryStartActivity(Intent intent) {
    try {
      context.startActivity(intent);
      return true;
    } catch (Exception ignored) {
      return false;
    }
  }

  @SuppressWarnings("deprecation")
  private boolean isPackageInstalled(PackageManager pm, String packageName) {
    try {
      pm.getPackageInfo(packageName, 0);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  public static void bringAppToForeground(Context ctx) {
    if (ctx == null) return;
    try {
      Intent reopen = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
      if (reopen != null) {
        reopen.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        ctx.startActivity(reopen);
      }
    } catch (Exception ignored) {
    }
  }

  public static void dispatchWatchCompletedEvent(final String sessionId, final int watchedSeconds) {
    String js = "window.dispatchEvent(new CustomEvent('hk-native-watch-complete', { detail: { sessionId: "
        + JSONObject.quote(sessionId != null ? sessionId : "")
        + ", watchedSeconds: "
        + watchedSeconds
        + ", playbackVerified: false"
        + " } }));";
    dispatchEventToWebView(js);
  }

  public static void dispatchWatchCancelledEvent(final String sessionId, final String reason) {
    String js = "window.dispatchEvent(new CustomEvent('hk-native-watch-cancelled', { detail: { sessionId: "
        + JSONObject.quote(sessionId != null ? sessionId : "")
        + ", reason: "
        + JSONObject.quote(reason != null ? reason : "cancelled")
        + " } }));";
    dispatchEventToWebView(js);
  }

  public static void dispatchExpandAppEvent() {
    dispatchEventToWebView("window.dispatchEvent(new CustomEvent('hk-native-watch-expand'));");
  }
}
