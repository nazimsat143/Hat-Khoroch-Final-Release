-- Ensure transaction_ledger, wallets, deposit_requests, withdrawal_requests, profiles, and referral tables
-- broadcast real-time Postgres changes to the User App immediately on Admin review.
do $$
declare
  t text;
  live_tables text[] := array[
    'wallets',
    'transaction_ledger',
    'deposit_requests',
    'withdrawal_requests',
    'activation_requests',
    'profiles',
    'notifications',
    'referral_commissions',
    'user_referral_level_states'
  ];
begin
  foreach t in array live_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I replica identity full', t);
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when others then null;
      end;
    end if;
  end loop;
end $$;
