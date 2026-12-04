# নতুন Supabase সংযোগ — কাজের রিপোর্ট

- মূল User App, Web Admin PWA এবং Android Admin web config একই নতুন Project URL ও Publishable Key ব্যবহার করে।
- Client code-এ legacy `VITE_SUPABASE_ANON_KEY` fallback নেই।
- কোনো service-role/secret key frontend বা ZIP-এ রাখা হয়নি।
- Static validation ও ZIP integrity পরীক্ষা করা হয়েছে।
- SQL schema/migrations source package-এ আছে; এই পরিবেশ থেকে live Supabase-এ SQL execute করা হয়নি।
- Live Auth, RLS, RPC, database rows, production build ও Netlify deploy এখানে যাচাই করা হয়নি।

Migration order ও already-applied base schema সংক্রান্ত নির্দেশনা `supabase/NEW-PROJECT-SETUP-BN.md`-এ দেখুন।
