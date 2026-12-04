-- Allow OAuth profiles to exist without a phone number. Phone/password signup
-- continues to require a valid phone in the application; NULL is only for OAuth.
-- Apply after 20261027_referral_bonus_on_activation.sql.
alter table public.profiles alter column phone drop not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer uuid;
  ref_code text;
begin
  ref_code := nullif(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code',''))),'');
  insert into public.profiles(id, full_name, phone)
  values(new.id, coalesce(new.raw_user_meta_data->>'full_name',''), new.phone)
  on conflict (id) do nothing;
  insert into public.wallets(user_id) values(new.id) on conflict (user_id) do nothing;
  if ref_code is not null then
    select id into referrer from public.profiles
      where referral_code = ref_code and id <> new.id limit 1;
    if referrer is not null then
      insert into public.referral_relationships(referrer_id, referred_id, status)
      values(referrer, new.id, 'registered')
      on conflict (referred_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;
