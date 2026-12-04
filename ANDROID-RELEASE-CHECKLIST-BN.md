# Android Release Checklist — হাত খরচ

- [ ] Netlify production URL নিশ্চিত
- [ ] PWA manifest ও icon production URL-এ লোড হয়
- [ ] স্থায়ী Android application ID নির্বাচন
- [ ] Signing keystore তৈরি ও নিরাপদ backup
- [ ] Signed APK build
- [ ] AAB build (ভবিষ্যৎ Play Store)
- [ ] `/.well-known/assetlinks.json`-এ সঠিক package + SHA-256 fingerprint
- [ ] Android App Links যাচাই
- [ ] APK download HTTPS link পরীক্ষা
- [ ] Referral link -> install/download -> first launch -> signup -> server attribution পরীক্ষা
- [ ] Sign up/login, tasks, wallet, referral, support পরীক্ষা
- [ ] Offline shell ও reconnect behavior পরীক্ষা
- [ ] Android 10+ এবং একাধিক Chrome/Android version-এ পরীক্ষা

কোনো item বাস্তবে পরীক্ষা না করা পর্যন্ত completed চিহ্ন দেবেন না।
