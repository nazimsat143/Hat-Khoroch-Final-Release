-- ============================================================
-- 20261130: ADMIN-CONTROLLED REFERRAL SHARE NOTICE
-- Adds support_settings.referral_share_note, seeds default notice,
-- and refreshes admin_save_all_settings RPC.
-- ============================================================

alter table public.support_settings add column if not exists referral_share_note text default '';

insert into public.support_settings (id) values ('primary') on conflict (id) do nothing;

update public.support_settings
set referral_share_note = $hk_ref_note$⚠️ এটি কোনো জুয়া বা গেমিং সাইট নয়।
🇧🇩 হাত খরচ (Pocket Money) একটি পরিশ্রম ও দক্ষতাভিত্তিক অনলাইন প্ল্যাটফর্ম—বাংলাদেশি মানুষের বেকারত্ব দূর করার লক্ষ্যে তৈরি।

⚡ প্রতিটি সফল/অ্যাক্টিভ রেফারে ৳75!
আপনার দক্ষতা ও কাজের ওপরই আয়ের মান নির্ভর করবে।

✨ মূল সুবিধা:
• দক্ষতা ও কাজের মাধ্যমে আয়ের সুযোগ
• অনলাইনে কাজ ও ওয়ার্কার হিসেবে যুক্ত হয়ে আয়ের সুযোগ
• ভিডিও দেখে পয়েন্ট অর্জন
• পয়েন্ট দিয়ে নিজের Facebook ও YouTube ভিডিও প্রমোট ও বুস্ট করা
• প্ল্যাটফর্মের ইউজারদের মাধ্যমেই অর্গানিক ভিউ পাওয়ার সুযোগ
• ধাপে ধাপে লেভেল ও লিডারবোর্ড অগ্রগতি

🔒 অ্যাপটি প্লে স্টোর বা অন্য কোনো সাইটে সার্চ দিলে পাওয়া যাবে না। অবশ্যই কোনো রেফার লিংক থেকেই ইন্সটল করতে হবে।

📲 আরো বিস্তারিত জানতে এখনই এই হাত খরচ (Pocket Money) অ্যাপটা ইন্সটল করুন:$hk_ref_note$
where id = 'primary'
  and coalesce(trim(referral_share_note), '') = '';

do $$
begin
  alter table public.support_settings replica identity full;
  alter publication supabase_realtime add table public.support_settings;
exception when others then null;
end $$;

notify pgrst, 'reload schema';
