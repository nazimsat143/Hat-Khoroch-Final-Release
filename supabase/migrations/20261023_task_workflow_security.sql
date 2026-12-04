-- Secure task submission and idempotent reward approval workflow.
-- Apply after schema.sql and 20261023_activation_support_withdrawal.sql.

-- Enforce ledger idempotency at the database layer for upgraded installations too.
-- If this fails, inspect and reconcile pre-existing duplicate non-null keys before retrying.
create unique index if not exists transaction_ledger_idempotency_key_unique
  on public.transaction_ledger(idempotency_key)
  where idempotency_key is not null;

-- Direct client inserts bypass cooldown checks; task submissions must use submit_task().
drop policy if exists submissions_insert_own on public.task_submissions;
drop policy if exists "submissions_insert_own" on public.task_submissions;

create or replace function public.submit_task(p_task_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t public.tasks%rowtype;
  last_submit timestamptz;
  submission_id uuid;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  if exists(select 1 from public.profiles where id=uid and is_banned=true) then
    raise exception 'account_banned';
  end if;
  -- The blueprint requires manual approval of the activation fee before earning tasks.
  if not exists(select 1 from public.profiles where id=uid and is_activated=true) then
    raise exception 'account_not_activated';
  end if;
  select * into t from public.tasks where id=p_task_id and is_active=true;
  if not found then raise exception 'task_not_active'; end if;

  -- Serialize submissions for the same user/task pair to prevent simultaneous cooldown bypass.
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_task_id::text, 0));
  select max(submitted_at) into last_submit
  from public.task_submissions
  where user_id=uid and task_id=p_task_id and status in ('submitted','under_review','approved','completed');
  if last_submit is not null and last_submit + make_interval(hours => t.cooldown_hours) > now() then
    raise exception 'task_cooldown_active';
  end if;

  insert into public.task_submissions(user_id,task_id,status)
  values(uid,p_task_id,'submitted') returning id into submission_id;
  return submission_id;
end;
$$;
revoke all on function public.submit_task(uuid) from public;
grant execute on function public.submit_task(uuid) to authenticated;

create or replace function public.admin_review_task_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  sub public.task_submissions%rowtype;
  t public.tasks%rowtype;
  uid uuid;
  idem text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into sub from public.task_submissions where id=p_submission_id for update;
  if not found then raise exception 'task_submission_not_found'; end if;
  if sub.status not in ('submitted','under_review') then raise exception 'task_submission_already_reviewed'; end if;
  select * into t from public.tasks where id=sub.task_id;
  if not found then raise exception 'task_not_found'; end if;
  uid := sub.user_id;
  idem := 'task-reward:' || sub.id::text;

  update public.task_submissions
  set status=case when p_approve then 'approved' else 'rejected' end,
      reviewed_at=now(), reviewer_id=auth.uid(), review_note=left(coalesce(p_note,''),500)
  where id=sub.id;

  if p_approve then
    if exists(select 1 from public.profiles where id=uid and is_banned=true) then
      raise exception 'account_banned';
    end if;
    -- Fail closed if a ledger credit already exists for this submission.
    if exists(select 1 from public.transaction_ledger where idempotency_key=idem) then
      raise exception 'task_reward_already_credited';
    end if;
    -- The submission row lock and unique idempotency key protect the credit.
    update public.wallets
      set available_balance=available_balance+t.reward_amount,
          lifetime_earnings=lifetime_earnings+t.reward_amount,
          updated_at=now()
      where user_id=uid;
    if not found then raise exception 'wallet_not_found'; end if;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(uid,t.reward_amount,'available','task_reward','টাস্ক রিওয়ার্ড',sub.id,idem);
  end if;

  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),case when p_approve then 'task_submission_approved' else 'task_submission_rejected' end,
    'task_submission',sub.id,jsonb_build_object('user_id',uid,'task_id',sub.task_id,'reward_amount',case when p_approve then t.reward_amount else 0 end,'note',left(coalesce(p_note,''),500)));
end;
$$;
revoke all on function public.admin_review_task_submission(uuid,boolean,text) from public;
grant execute on function public.admin_review_task_submission(uuid,boolean,text) to authenticated;
