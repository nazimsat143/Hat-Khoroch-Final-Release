# হাত খরচ — Native Android Floating Watch Overlay সেটআপ গাইড (YouTube & Facebook App Mode)

এই গাইডটি অনুসরণ করে User Android APK (`com.hatkhoroch.app`) বিল্ড করলে ইউজার যখন **Watch & Earn** থেকে ভিডিও প্লে করবে, তখন:
1. সরাসরি অফিশিয়াল **YouTube App** অথবা **Facebook App** চালু হয়ে আসল ভিডিও প্লে হবে।
2. অন্য অ্যাপের উপরে **হাত খরচ** অ্যাপের মিনি **Floating Countdown Overlay Card** (`24s • Watching • Earning +1 pt/s • Tap to expand app`) ভেসে থাকবে।
3. নির্ধারিত সময় শেষ হলে ওভারলে অটো বন্ধ হয়ে **হাত খরচ** অ্যাপ সামনে চলে আসবে, পয়েন্ট যুক্ত হবে এবং `10–15 SEC` কাউন্টডাউন শেষে অটোমেটিক পরের ভিডিও আবার YouTube/Facebook অ্যাপে চালু হয়ে যাবে।

> নোট: সাধারণ মোবাইল ব্রাউজার/PWA নিরাপত্তা নীতির কারণে কোনো ওয়েবসাইট অন্য অ্যাপের ওপর `SYSTEM_ALERT_WINDOW` ওভারলে দেখাতে পারে না; তাই ব্রাউজার/PWA-তে অ্যাপের ভেতরেই **Immersive Floating Overlay** মোডে কাজ করে, এবং Android APK-তে নেটিভভাবে YouTube/Facebook অ্যাপের ওপরে ভাসে।

---

## APK বিল্ডের সময় যা করবেন (`npx cap add android` করার পর)

1. `android-overlay-source/WatchOverlayBridge.java` এবং `android-overlay-source/WatchOverlayService.java` ফাইল দুটি কপি করে বসান:
   `android/app/src/main/java/com/hatkhoroch/app/` ফোল্ডারে।
2. `android-overlay-source/MainActivity-snippet.java` অনুযায়ী `MainActivity.java`-তে `HatKhorochWatchOverlay` JavascriptInterface যুক্ত করুন।
3. `android-overlay-source/AndroidManifest-overlay-snippet.xml`-এ থাকা `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE`, `<queries>` এবং `<service android:name="com.hatkhoroch.app.WatchOverlayService" ... />` অংশগুলো `android/app/src/main/AndroidManifest.xml`-এ যুক্ত করুন।
4. এরপর `npm run build && npx cap sync android` চালিয়ে Android Studio থেকে **Build APK(s)** করুন।
