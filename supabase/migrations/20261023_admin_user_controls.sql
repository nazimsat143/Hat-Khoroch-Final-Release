-- Audited in-app admin user suspension controls. Admins cannot suspend themselves or other admins.
create or replace function public.admin_set_user_banned(p_user_id uuid, p_banned boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare target public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null or p_banned is null then raise exception 'invalid_request'; end if;
  if p_user_id = auth.uid() then raise exception 'cannot_change_own_ban_status'; end if;
  select * into target from public.profiles where id=p_user_id for update;
  if not found then raise exception 'user_not_found'; end if;
  if target.role = 'admin' then raise exception 'cannot_change_admin_account'; end if;
  update public.profiles set is_banned=p_banned where id=p_user_id;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),case when p_banned then 'user_banned' else 'user_unbanned' end,'profile',p_user_id,
    jsonb_build_object('note',left(coalesce(p_note,''),500),'previous_status',target.is_banned,'new_status',p_banned));
end; $$;

revoke all on function public.admin_set_user_banned(uuid,boolean,text) from public, anon;
grant execute on function public.admin_set_user_banned(uuid,boolean,text) to authenticated;
