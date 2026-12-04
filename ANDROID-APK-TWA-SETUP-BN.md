# হাত খরচ (Pocket Money) — Android APK/TWA প্রস্তুতি

## এই প্যাকেজে
- বিদ্যমান হোমপেজ, প্রোফাইল, রেফারেল UI অপরিবর্তিত রাখা হয়েছে।
- বিদ্যমান PWA manifest, icons, service worker এবং Netlify build configuration রাখা হয়েছে।
- প্রজেক্টে Capacitor Android dependencies/scripts আগে থেকেই আছে; আলাদা Android build-এর জন্য সেটিও বিকল্প।
- রেফারেল পেজে `apkUrl` সেটিং থাকলে APK download link দেখানোর বিদ্যমান UI রয়েছে। APK প্রকাশের পর admin settings-এ স্থায়ী HTTPS APK URL বসাতে হবে।

## গুরুত্বপূর্ণ: APK এখনো তৈরি নয়
শুধু ZIP-এ TWA/Android নির্দেশিকা যোগ করলে signed APK তৈরি হয় না। নির্ভুল Android package তৈরি করতে Netlify-তে deploy হওয়া চূড়ান্ত HTTPS domain, Android application ID, এবং signing key দরকার। Domain না জেনে `assetlinks.json` বা TWA domain verification সঠিকভাবে চূড়ান্ত করা যায় না।

## প্রস্তাবিত পথ: TWA + Bubblewrap
এতে ওয়েব অ্যাপ পূর্ণ স্ক্রিনে চলে এবং Chrome address bar থাকে না, যখন Digital Asset Links যাচাই সফল হয়।

1. প্রজেক্ট Netlify-তে deploy করুন এবং চূড়ান্ত HTTPS URL নিশ্চিত করুন।
2. Node.js/Java/Android SDK-যুক্ত কম্পিউটার বা cloud build environment-এ Bubblewrap সেটআপ করুন।
3. `bubblewrap init --manifest https://YOUR-DOMAIN/manifest.webmanifest` চালান। `YOUR-DOMAIN`-এর জায়গায় আসল ডোমেইন বসাতে হবে।
4. Application ID-টি স্থায়ীভাবে বেছে নিন; ভবিষ্যতের Play Store সংস্করণেও একই ID রাখতে হবে।
5. Bubblewrap build করে signed APK এবং Play Store-এর জন্য AAB তৈরি করুন। Signing keystore ও password নিরাপদে ব্যাকআপ রাখুন; কাউকে password পাঠাবেন না।
6. উৎপন্ন signing certificate-এর SHA-256 fingerprint নিয়ে `https://YOUR-DOMAIN/.well-known/assetlinks.json` প্রকাশ করুন। JSON-এ আসল package name ও fingerprint না বসানো পর্যন্ত TWA browser bar লুকানোর verification সম্পূর্ণ হবে না।
7. Android App Links ও referral intent পরীক্ষা করুন। নতুন ইনস্টল থেকে প্রথম launch-এ referral code অ্যাপের মধ্যে পৌঁছেছে এবং server/database-এ referrer যুক্ত হয়েছে—বাস্তব ডিভাইসে নিশ্চিত করুন।
8. APK-কে HTTPS-এ হোস্ট করুন এবং admin settings-এর APK download URL-এ সেট করুন। সাধারণ web referral URL ও APK download URL আলাদা রাখতে হবে।

## রেফারেল প্রবাহের বাস্তব সীমা
- Android সাধারণ web link থেকে APK নীরবে ইনস্টল করে না; ব্যবহারকারীকে ডাউনলোড ও Android install confirmation দিতে হয়।
- অ্যাপ ইনস্টল থাকার পর verified Android App Links সরাসরি অ্যাপ খুলতে পারে।
- ইনস্টল হওয়ার আগে ক্লিক করা referral code APK-তে স্বয়ংক্রিয়ভাবে পৌঁছানো সব ক্ষেত্রেই নিশ্চিত নয়। এটি নির্ভরযোগ্য করতে deferred deep-link ব্যবস্থা বা install landing flow + pending referral attribution backend দরকার।
- একাধিক account/একই device, self-referral, referral expiry, এবং reward approval server-side যাচাই করা উচিত। শুধু local storage-কে চূড়ান্ত referral proof ধরা যাবে না।

## Offline আচরণ
বর্তমান service worker shell ও কিছু GET response cache করে। এটি সম্পূর্ণ offline login বা database access নিশ্চিত করে না। Authentication, referral, wallet, task rewards ও server data-এর জন্য internet প্রয়োজন; offline-এ কেবল cached shell/আগে দেখা কিছু static content দেখানো যেতে পারে।

## Android App Links ও Deep Link কনফিগারেশন (Native APK)
1. `public/.well-known/assetlinks.json` ফাইলে আপনার রিলিজ সাইনিং কি-র প্রকৃত `sha256_cert_fingerprints` বসিয়ে Netlify-তে deploy করুন।
2. `android/app/src/main/AndroidManifest.xml`-এর `MainActivity`-তে নিচের `<intent-filter>` যোগ করুন, যাতে `/invite/:code`, `/r/:code`, এবং `hatkhoroch://invite/:code` সরাসরি অ্যাপের ভেতরে ওপেন হয়:
   - `android:autoVerify="true"` সহ `https` + আপনার Netlify ডোমেইন (`pathPrefix="/invite"`, `pathPrefix="/r"`, `pathPrefix="/register"`)
   - কাস্টম স্কিম fallback: `<data android:scheme="hatkhoroch" android:host="invite" />`
3. অ্যাপ ওপেন হলেই `App.tsx` (`setupCapacitorDeepLinkListener`) + `Register.tsx` স্বয়ংক্রিয়ভাবে রেফারেল কোড ও অ্যাট্রিবিউশন টোকেন ধরে `claim_referral_code` / `signUp`-এ সংরক্ষণ করবে।

## Build যাচাই
এই পরিবেশে dependency install, Android SDK/Java build, signing, Netlify deploy, এবং real-phone test সম্পন্ন হয়নি। তাই এই ফাইলটি build guide—APK-ready verified release-এর দাবি নয়।
