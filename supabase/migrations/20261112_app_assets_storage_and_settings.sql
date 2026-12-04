-- 20261112_app_assets_storage_and_settings.sql
-- Storage bucket for developer photos, logos and app assets + ensure settings synchronization

-- 1. Create app-assets storage bucket if it does not exist
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'app-assets',
  'app-assets',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']
)
on conflict (id) do update set public = true;

-- 2. Storage object policies
drop policy if exists "Public Access to App Assets" on storage.objects;
create policy "Public Access to App Assets" on storage.objects
  for select to public
  using (bucket_id = 'app-assets');

drop policy if exists "Authenticated Upload to App Assets" on storage.objects;
create policy "Authenticated Upload to App Assets" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'app-assets');

drop policy if exists "Authenticated Update to App Assets" on storage.objects;
create policy "Authenticated Update to App Assets" on storage.objects
  for update to authenticated
  with check (bucket_id = 'app-assets');

drop policy if exists "Authenticated Delete from App Assets" on storage.objects;
create policy "Authenticated Delete from App Assets" on storage.objects
  for delete to authenticated
  using (bucket_id = 'app-assets');

-- 3. Ensure support_settings columns exist and default row is present
alter table public.support_settings add column if not exists developer_photo_url text default '';
alter table public.support_settings add column if not exists developer_name text default 'মোঃ নাজিম হোসেন';
alter table public.support_settings add column if not exists developer_title text default 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার';
alter table public.support_settings add column if not exists developer_bio text default 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।';
alter table public.support_settings add column if not exists developer_youtube_url text default 'https://youtube.com';
alter table public.support_settings add column if not exists developer_facebook_url text default 'https://facebook.com';
alter table public.support_settings add column if not exists developer_whatsapp_url text default '+880 1717 234567';
alter table public.support_settings add column if not exists developer_telegram_url text default 'https://t.me/HatKhorochOfficial';
alter table public.support_settings add column if not exists developer_tiktok_url text default 'https://tiktok.com/@hatkhoroch';
alter table public.support_settings add column if not exists developer_website_url text default 'https://hatkhoroch.netlify.app';

alter table public.support_settings add column if not exists support_notice_text text default 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।';
alter table public.support_settings add column if not exists support_whatsapp_number text default '+880 1717 234567';
alter table public.support_settings add column if not exists support_telegram_username text default '@HatKhorochSupport';

alter table public.support_settings add column if not exists footer_text text default 'Hat Khoroch - Pocket Money';
alter table public.support_settings add column if not exists footer_subtext text default 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!';
alter table public.support_settings add column if not exists app_logo_url text default '';

-- 4. Re-grant permissions
grant select on public.support_settings to anon, authenticated;
grant insert, update, delete on public.support_settings to authenticated;
