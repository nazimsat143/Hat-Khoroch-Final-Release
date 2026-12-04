# হাত খরচ — বিনামূল্যের Native Android App Build

এই ফোল্ডার `admin-android-source/` হলো আলাদা Admin App-এর Capacitor Android source project। এটি User App-এর মূল UI source-কে পরিবর্তন করে না। Android build-এর পরে Admin App একটি স্বতন্ত্র Android package হবে (`com.hatkhoroch.admin`) এবং WebView-তে ব্রাউজারের address/navigation bar থাকবে না। Android-এর নিজস্ব permission/install prompts অপারেটিং সিস্টেমের অংশ, সেগুলো লুকানো যায় না।

## গুরুত্বপূর্ণ অবস্থা
- এই ZIP-এ **APK ফাইল তৈরি করা নেই**। APK তৈরি করতে Android SDK/Android Studio ও JDK-সহ কম্পিউটার বা উপযুক্ত cloud build runner দরকার।
- Admin App-এ বর্তমান source-এ Supabase publishable key ব্যবহৃত হয়; এটি public client key। কখনো service-role/secret key অ্যাপে রাখবেন না।
- লাইভ ডেটা/অ্যাকশন কাজ করার জন্য Supabase schema, RLS policies, admin role/profile row এবং সংশ্লিষ্ট RPC-গুলো মিলিয়ে যাচাই করতে হবে। UI থাকা মানেই সব backend action live-tested নয়।
- Native project-এ app icon/splash assets ও signing configuration release build-এর আগে সেট করতে হবে।

## Android APK তৈরি (বিনামূল্যের toolchain)
1. ZIP extract করুন এবং `admin-android-source` ফোল্ডারে যান।
2. Node.js LTS, JDK এবং Android SDK/Android Studio ইনস্টল থাকা কম্পিউটারে চালান:
   ```bash
   npm install
   npx cap add android
   npx cap sync android
   npx cap open android
   ```
3. Android Studio-তে Gradle sync শেষ হলে Build > Build APK(s) নির্বাচন করুন। Debug APK সাধারণত `android/app/build/outputs/apk/debug/app-debug.apk`-এ থাকবে। Release APK-র জন্য নিজের নিরাপদ signing key সেট করুন।
4. APK নিরাপদভাবে হোஸ்ட் করে Admin App download page-এ URL যুক্ত করুন. Build/signing key-ஐ শেয়ার করবেন না.

## User App
Root project-இன் `capacitor.config.ts` மற்றும் `package.json` User App-க்கான Capacitor build configuration-ஐ வைத்திருக்கிறது. User App-কে আলাদা Android APK হিসেবে build করতে root project-এ `npm install`, `npx cap add android` (முதல் முறை மட்டும்), `npm run android:sync`, பின்னர் Android Studio Build APK(s) ব্যবহার করুন. User App UI மாற்றப்படவில்லை.

## Link/install behaviour
- Direct APK link download শুরু করতে পারে; Android সাধারণত user confirmation ছাড়া APK silently install করতে দেয় না.
- APK install হওয়ার পর এটি native Android app হিসেবে launcher icon থেকে খোলে; website header/address bar দেখায় না.
- Admin/User App-এর referral deep link এবং attribution end-to-end পরীক্ষা করতে হবে।
- Netlify URL নিজে থেকে APK তৈরি করে না; APK build করে hosting-এ upload করতে হবে।
