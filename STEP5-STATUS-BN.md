# ধাপ ৫ — Live database testing status

- Automated live integration harness: প্রস্তুত (`scripts/test-task-reward-live.mjs`).
- Static QA: 80/80 pass.
- Live Supabase execution: **pending** — এই workspace-এ project credentials এবং dedicated test accounts/task নেই।
- Dependency installation: npm install timeout হয়েছে; production build/typecheck এখনও হয়নি.

Run instructions, environment variables, expected checks and safety precautions: `TASK-REWARD-LIVE-TEST-GUIDE-BN.md`.

Live test সফল হয়েছে বলা যাবে শুধু test project-এ script চালিয়ে সব PASS দেখা এবং wallet/ledger/submission state যাচাই করার পর।
