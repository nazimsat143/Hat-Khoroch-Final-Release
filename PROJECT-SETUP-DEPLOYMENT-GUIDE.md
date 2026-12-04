# হাত খরচ (Pocket Money) — Project Setup & Deployment Guide

**Updated:** 2026-11-30  
**GitHub Repository:** `https://github.com/nazimsat143/Pocket-Money-pro`  
**Netlify URL:** `https://hatkhoroch.netlify.app`  
**Supabase URL:** `https://zeeinbrbljsuaysdotow.supabase.co`

---

## ১. Supabase Database Setup (Zero Data Loss, Idempotent)

Supabase Dashboard → **SQL Editor**-এ নিচের দুটি ফাইল (ইতিমধ্যেই ডাটাবেজে বেজ টেবিল থাকলে শুধু এটি) নিরাপদভাবে রান করুন:

1. `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql`
   - Global App Refresh (`app_refresh_commands`), Automatic Error Monitor (`app_error_logs`), Admin Live Financial Overview, Multi-Platform Watch Points, ও Campaign RPC/টেবিল নিশ্চিত করে।
2. `HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql`
   - Row Level Security (RLS) নীতিমালা, non-admin সুরক্ষা ও verification query সম্পন্ন করে।

> **বিঃদ্রঃ** একদম নতুন/খালি Supabase প্রজেক্ট হলে প্রথমে `supabase/schema.sql` ও `supabase/migrations/` ক্রমানুসারে চালিয়ে তারপর উপরের ফাইনাল স্ক্রিপ্ট রান করুন। কোনো existing user, wallet বা referral ডাটা মুছবে না।

---

## ২. GitHub Repository Update & Android APK Build

1. Admin Homepage Download Section থেকে **`Hat-Khoroch-Final-GitHub-Upload-Package.zip`** ডাউনলোড ও Unzip করুন।
2. `https://github.com/nazimsat143/Pocket-Money-pro` রিপোজিটরিতে সব ফাইল আপলোড/পুশ করুন।
3. **Signed Release APK ও App Links Fingerprint-এর জন্য GitHub Repo Secrets সেট করুন** (`Settings → Secrets and variables → Actions`):
   - `ANDROID_KEYSTORE_BASE64` (আপনার `.jks` ফাইলের Base64)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
4. **Actions ট্যাব থেকে দুটি Workflow রান করুন:**
   - `Build Hat Khoroch User Android APK` (`com.hatkhoroch.app`)
   - `Build Hat Khoroch Admin Android APK` (`com.hatkhoroch.admin`)
5. Workflow লগে প্রিন্ট হওয়া `SHA256` fingerprint কপি করে `public/.well-known/assetlinks.json`-এ আপডেট করুন এবং পুনরায় ডিপ্লয় করুন।
6. তৈরি হওয়া `.apk` ফাইল দুটি **GitHub Releases** অথবা **Supabase Storage (`app-assets`)**-এ আপলোড করে সেই **স্থায়ী HTTPS ডাউনলোড লিংক** Admin App-এর `Update Management Center`-এ সেট করুন (অস্থায়ী GitHub Actions artifact লিংক ব্যবহার করবেন না)।

---

## ৩. Netlify Web & PWA Deployment

1. **GitHub Auto Deploy** (প্রস্তাবিত): Netlify-তে `nazimsat143/Pocket-Money-pro` কানেক্ট করে Build command `npm run build`, Publish directory `dist` রাখুন।
2. **Netlify Environment Variables:**
   - `VITE_SUPABASE_URL` = `https://zeeinbrbljsuaysdotow.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = `sb_publishable_3w6c-_NKj-mNn4bzQCqwEg_M53A3aGS`
   - (`VITE_USER_APK_DOWNLOAD_URL` এখন সম্পূর্ণ ঐচ্ছিক এবং প্রয়োজন নেই; Admin Panel থেকেই ডাউনলোড লিংক নিয়ন্ত্রিত হয়।)
3. **Direct Drag & Drop Deploy:** `Hat-Khoroch-Final-Netlify-Build.zip` ডাউনলোড করে Unzip করলে ভেতরের ফাইলগুলো সরাসরি Netlify Drop-এ আপলোড করা যাবে।
