package com.hatkhoroch.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * MainActivity hook for Hat Khoroch / Pocket Money (com.hatkhoroch.app).
 * Configures hardware-accelerated WebView, external download listener, deep-link forwarding,
 * and registers/cleans up the HatKhorochWatchOverlay JavascriptInterface bridge.
 */
public class MainActivity extends BridgeActivity {
  private WebView boundWebView;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    handleDeepLinkIntent(getIntent());

    WebView webView = getBridge() != null ? getBridge().getWebView() : null;
    if (webView != null) {
      boundWebView = webView;
      webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
      WebSettings settings = webView.getSettings();
      settings.setDomStorageEnabled(true);
      settings.setDatabaseEnabled(true);
      webView.addJavascriptInterface(new WatchOverlayBridge(this, webView), "HatKhorochWatchOverlay");

      // Handle file/APK downloads triggered inside Android WebView via external browser / DownloadManager
      webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
        if (url == null || url.trim().isEmpty()) return;
        try {
          Uri parsed = Uri.parse(url.trim());
          String scheme = parsed.getScheme();
          if (scheme == null || (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
            return;
          }
          Intent downloadIntent = new Intent(Intent.ACTION_VIEW, parsed);
          downloadIntent.addCategory(Intent.CATEGORY_BROWSABLE);
          downloadIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          startActivity(downloadIntent);
        } catch (Exception ignored) {
          // ignore if no external browser available
        }
      });
    }
  }

  @Override
  public void onResume() {
    super.onResume();
    WatchOverlayBridge.onHostAppResumed(this);
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    handleDeepLinkIntent(intent);
  }

  @Override
  public void onDestroy() {
    if (boundWebView != null) {
      WatchOverlayBridge.clearActiveWebView(boundWebView);
      boundWebView = null;
    }
    super.onDestroy();
  }

  private void handleDeepLinkIntent(Intent intent) {
    if (intent == null) return;
    Uri data = intent.getData();
    if (data != null) {
      WatchOverlayBridge.recordIncomingDeepLink(data.toString());
    }
  }
}
