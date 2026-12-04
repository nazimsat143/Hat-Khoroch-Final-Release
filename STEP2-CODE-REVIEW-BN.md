# ধাপ ২ — কোড পর্যালোচনা ও অতিরিক্ত যাচাই

তারিখ: ২৩ অক্টোবর ২০২৬

## এই ধাপে করা কাজ

- SQL workflow ও client RPC call মিলিয়ে দেখা হয়েছে: task submission, task review/reward, activation review, withdrawal reservation/review, admin ban/unban।
- Withdrawal review-এ action allowlist (`paid` / `rejected`) এবং request/wallet row locking-এর উপস্থিতি যাচাই করা হয়েছে।
- Security hardening migration-এ financial table direct mutation বন্ধ, direct withdrawal insert policy drop, privileged RPC execution সীমিত, এবং read-only client access বজায় রাখার নিয়ম static checks-এ যোগ করা হয়েছে।
- Admin ban RPC-তে null input, self-ban এবং admin account target block করার শর্ত যাচাই করা হয়েছে।
- Static QA script-এ একটি reporting bug সংশোধন করা হয়েছে: অতিরিক্ত checks আগে summary-র পরে চলছিল, ফলে final count সঠিকভাবে দেখাত না। এখন সব checks শেষে count দেখায়।

## ফলাফল

- Static QA: **73/73 passed, 0 failed**.
- ZIP integrity: পরীক্ষা করা হয়েছে; archive ত্রুটিমুক্ত।
- TypeScript check চেষ্টা করা হয়েছে, কিন্তু `node_modules`-এ React, Supabase ও অন্যান্য project dependencies নেই। ফলে module resolution ব্যর্থ হয়েছে; এই ফলাফল source type error প্রমাণ করে না এবং successful typecheck-ও নয়।
- Supabase migration বাস্তব project-এ প্রয়োগ করে পরীক্ষা করা হয়নি।

## এখনো নিশ্চিত নয়

Static checks মূলত source pattern ও ফাইল উপস্থিতি পরীক্ষা করে। এগুলো live database behavior, RLS runtime behavior, concurrency বা সম্পূর্ণ application build নিশ্চিত করে না। পরবর্তী ধাপে dependency installation/build পরিবেশের সমস্যা এবং live integration পরীক্ষার জন্য প্রয়োজনীয় প্রস্তুতি আলাদা করে সামলাতে হবে।
