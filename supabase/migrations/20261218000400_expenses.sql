-- 経費申請の状態遷移・領収書・振込

-- 実際に振り込まれた額（取消・訂正を反映した、台帳から計算する唯一の値）
create function private.expense_paid_total(p_request uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(signed_amount), 0)::integer from public.accounting_transactions where expense_request_id = p_request
$$;

create function private.lock_expense(p_id uuid) returns public.expense_requests
language plpgsql security definer set search_path = '' as $$
declare v public.expense_requests;
begin
  select * into v from public.expense_requests where id = p_id and deleted_at is null for update;
  if v.id is null then perform private.fail('申請が見つかりません'); end if;
  return v;
end $$;

-- 本人の申請だけを返す。他人のものは存在しないのと同じ扱いにする
create function private.lock_my_expense(p_id uuid, p_user uuid) returns public.expense_requests
language plpgsql security definer set search_path = '' as $$
declare v public.expense_requests;
begin
  select * into v from public.expense_requests where id = p_id and applicant_id = p_user and deleted_at is null for update;
  if v.id is null then perform private.fail('申請が見つかりません'); end if;
  return v;
end $$;

create function private.log_expense_event(p_id uuid, p_from public.expense_status, p_to public.expense_status, p_actor uuid,
  p_reason text default null, p_before integer default null, p_after integer default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.expense_status_events (request_id, from_status, to_status, actor_id, reason, amount_before, amount_after)
  values (p_id, p_from, p_to, p_actor, p_reason, p_before, p_after)
$$;

-- 前回と内容が変わっていれば、申請内容の控えを1つ追加する
create function private.snapshot_expense(p_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_snap jsonb; v_last jsonb; v_no integer;
begin
  select jsonb_build_object(
      'expense_type', c.name, 'used_on', r.used_on, 'project_name', r.project_name, 'content', r.content,
      'requested_amount', r.requested_amount, 'note', r.note,
      'receipts', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.original_name) order by e.created_at, e.id)
                            from public.expense_receipts e where e.request_id = r.id and e.removed_at is null), '[]'::jsonb))
    into v_snap
  from public.expense_requests r join public.categories c on c.id = r.expense_type_id where r.id = p_id;
  select snapshot, revision_no into v_last, v_no from public.expense_request_revisions where request_id = p_id order by revision_no desc limit 1;
  if v_last is distinct from v_snap then
    insert into public.expense_request_revisions (request_id, revision_no, snapshot, created_by)
    values (p_id, coalesce(v_no, 0) + 1, v_snap, p_actor);
  end if;
end $$;

create function private.assert_expense_complete(v public.expense_requests) returns void
language plpgsql stable security definer set search_path = '' as $$
declare c public.categories;
begin
  c := private.require_category(v.expense_type_id, 'expense_type');
  if v.used_on is null then perform private.fail('利用日を入力してください'); end if;
  if v.used_on > private.today() then perform private.fail('利用日に未来の日付は指定できません'); end if;
  if v.requested_amount is null then perform private.fail('申請金額を入力してください'); end if;
  if c.requires_project and (v.project_name is null or v.content is null) then
    perform private.fail('プロジェクト名と内容を入力してください');
  end if;
end $$;

create function private.is_overdue(p_used_on date, p_on date) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_on > (p_used_on + make_interval(months => (select expense_deadline_months from public.app_settings where id = 1)))::date
$$;

-- 申請者の操作 ---------------------------------------------------------------
create function public.save_expense(p_id uuid, p_type uuid, p_used_on date, p_project text, p_content text, p_amount integer, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v public.expense_requests; c public.categories;
begin
  perform private.enforce_rate_limit(v_uid, 'expense.save', 60);
  c := private.require_category(p_type, 'expense_type');
  if p_id is null then
    insert into public.expense_requests (applicant_id, expense_type_id, used_on, project_name, content, requested_amount, note)
    values (v_uid, p_type, p_used_on, case when c.requires_project then private.clean(p_project) end,
            case when c.requires_project then private.clean(p_content) end, p_amount, private.clean(p_note)) returning * into v;
    return v.id;
  end if;
  v := private.lock_my_expense(p_id, v_uid);
  if v.status not in ('draft', 'submitted', 'returned') then perform private.fail('この申請は修正できません'); end if;
  if v.status <> 'draft' and (p_used_on is null or p_amount is null) then perform private.fail('利用日と申請金額を入力してください'); end if;
  update public.expense_requests set expense_type_id = p_type, used_on = p_used_on,
    project_name = case when c.requires_project then private.clean(p_project) end,
    content = case when c.requires_project then private.clean(p_content) end,
    requested_amount = p_amount, note = private.clean(p_note), updated_at = now(),
    is_overdue = case when v.submitted_at is null then false
                      else private.is_overdue(p_used_on, (v.submitted_at at time zone 'Asia/Tokyo')::date) end
  where id = p_id returning * into v;
  if v.status = 'submitted' then
    perform private.assert_expense_complete(v);
    perform private.snapshot_expense(p_id, v_uid);
  end if;
  return p_id;
end $$;

create function public.submit_expense(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v public.expense_requests; v_name text;
begin
  v := private.lock_my_expense(p_id, v_uid);
  if v.status = 'submitted' then return; end if; -- 二重送信、または申請済みの修正（保存時に記録済み）
  if v.status not in ('draft', 'returned') then perform private.fail('この申請は提出できません'); end if;
  perform private.enforce_rate_limit(v_uid, 'expense.submit', 30);
  perform private.assert_expense_complete(v);
  -- 期限は最初の提出日で判定する（差し戻しで期限超過にならないように）
  update public.expense_requests set status = 'submitted', submitted_at = coalesce(submitted_at, now()), last_submitted_at = now(), updated_at = now(),
    is_overdue = private.is_overdue(used_on, coalesce((submitted_at at time zone 'Asia/Tokyo')::date, private.today())) where id = p_id;
  perform private.snapshot_expense(p_id, v_uid);
  perform private.log_expense_event(p_id, v.status, 'submitted', v_uid);
  perform private.write_audit_log(v_uid, 'expense.submit', 'expense_requests', p_id::text,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'submitted', 'requested_amount', v.requested_amount));
  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_treasurers(v_uid, 'expense_submitted', case v.status when 'returned' then '経費申請が再提出されました' else '新しい経費申請があります' end,
    v_name || 'さんから経費申請が届きました。', '/treasury/expenses/' || p_id, false);
end $$;

create function public.withdraw_expense(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v public.expense_requests;
begin
  v := private.lock_my_expense(p_id, v_uid);
  if v.status = 'withdrawn' then return; end if;
  if v.status not in ('draft', 'submitted', 'returned') then perform private.fail('この申請は取り下げできません'); end if;
  update public.expense_requests set status = 'withdrawn', updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, 'withdrawn', v_uid);
  perform private.write_audit_log(v_uid, 'expense.withdraw', 'expense_requests', p_id::text,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'withdrawn'));
end $$;

-- 領収書。ファイルの中身の検証はサーバーが行うため、登録は service_role からだけ呼べる
create function public.can_add_receipt(p_actor uuid, p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.expense_requests;
begin
  if not exists (select 1 from public.profiles where id = p_actor and status = 'active') then perform private.fail('利用できる会員ではありません'); end if;
  v := private.lock_my_expense(p_request, p_actor);
  if v.status not in ('draft', 'submitted', 'returned') then perform private.fail('この申請には添付できません'); end if;
  if (select count(*) from public.expense_receipts where request_id = p_request and removed_at is null) >= 5 then
    perform private.fail('添付できるのは5枚までです');
  end if;
end $$;

create function public.register_receipt(p_actor uuid, p_request uuid, p_path text, p_mime text, p_size integer, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.can_add_receipt(p_actor, p_request);
  if p_path not like p_actor || '/' || p_request || '/%' then perform private.fail('保存先が正しくありません'); end if;
  insert into public.expense_receipts (request_id, storage_path, mime_type, size_bytes, original_name, uploaded_by)
  values (p_request, p_path, p_mime, p_size, p_name, p_actor) returning id into v_id;
  if (select status from public.expense_requests where id = p_request) = 'submitted' then perform private.snapshot_expense(p_request, p_actor); end if;
  return v_id;
end $$;

create function public.remove_receipt(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v_req uuid; v public.expense_requests;
begin
  select request_id into v_req from public.expense_receipts where id = p_id and removed_at is null;
  v := private.lock_my_expense(v_req, v_uid);
  if v.status not in ('draft', 'submitted', 'returned') then perform private.fail('この申請の添付は変更できません'); end if;
  update public.expense_receipts set removed_at = now() where id = p_id;
  if v.status = 'submitted' then perform private.snapshot_expense(v_req, v_uid); end if;
end $$;

-- 会計担当者の操作 -----------------------------------------------------------
create function public.review_expense(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests;
begin
  v := private.lock_expense(p_id);
  if v.status = 'reviewing' then return; end if;
  if v.status <> 'submitted' then perform private.fail('申請済みの申請だけを確認中にできます'); end if;
  update public.expense_requests set status = 'reviewing', updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, 'reviewing', v_uid);
end $$;

-- p_revision は画面で見ていた申請内容の番号。見ている間に申請者が修正していたら承認しない
create function public.approve_expense(p_id uuid, p_amount integer, p_reason text, p_revision integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_self boolean; v_name text; v_reason text := private.clean(p_reason);
begin
  v := private.lock_expense(p_id);
  if v.status not in ('submitted', 'reviewing') then perform private.fail('この申請は承認できません'); end if;
  if p_revision is distinct from (select max(revision_no) from public.expense_request_revisions where request_id = p_id) then
    perform private.fail('申請内容が変更されています。画面を更新して確認し直してください');
  end if;
  if p_amount is null or p_amount <= 0 then perform private.fail('承認額を入力してください'); end if;
  if p_amount > v.requested_amount then perform private.fail('承認額は申請額を超えられません'); end if;
  if p_amount < v.requested_amount and v_reason is null then perform private.fail('減額する理由を入力してください'); end if;
  -- 退会処理と同時に走っても、退会した会員の申請を承認しないように、申請者の行を先に押さえる（退会処理は同じ行を更新用に押さえる）
  if (select status from public.profiles where id = v.applicant_id for share) = 'withdrawn' then
    perform private.fail('退会した会員の申請は承認できません');
  end if;
  if not exists (select 1 from public.bank_accounts where user_id = v.applicant_id) then
    perform private.fail('申請者の振込先口座が登録されていません');
  end if;
  v_self := v.applicant_id = v_uid;
  if v_self and not (select allow_self_approval from public.app_settings where id = 1) then
    perform private.fail('自分の申請は承認できません（設定で禁止されています）');
  end if;
  update public.expense_requests set status = 'approved', approved_amount = p_amount, approved_at = now(), approved_by = v_uid,
    is_self_approved = v_self, updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, 'approved', v_uid, v_reason, v.requested_amount, p_amount);
  perform private.write_audit_log(v_uid, case when v_self then 'expense.self_approve' else 'expense.approve' end, 'expense_requests', p_id::text,
    jsonb_build_object('status', v.status, 'requested_amount', v.requested_amount), jsonb_build_object('status', 'approved', 'approved_amount', p_amount, 'reason', v_reason));
  perform private.notify(v.applicant_id, 'expense_approved', '経費申請が承認されました', '経費申請が承認されました。振込をお待ちください。', '/expenses/' || p_id, true);
  if v_self then
    select full_name into v_name from public.profiles where id = v_uid;
    perform private.notify_treasurers(v_uid, 'expense_self_approved', '自己承認がありました', v_name || 'さんが自分の経費申請を承認しました。', '/treasury/expenses/' || p_id, true);
  end if;
end $$;

create function public.return_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_expense(p_id);
  if v.status not in ('submitted', 'reviewing') then perform private.fail('この申請は差し戻しできません'); end if;
  update public.expense_requests set status = 'returned', updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, 'returned', v_uid, v_reason);
  perform private.write_audit_log(v_uid, 'expense.return', 'expense_requests', p_id::text,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'returned', 'reason', v_reason));
  perform private.notify(v.applicant_id, 'expense_returned', '経費申請が差し戻されました', '経費申請が差し戻されました。理由を確認して修正してください。', '/expenses/' || p_id, true);
end $$;

create function public.delete_expense(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_expense(p_id);
  if v.submitted_at is null or v.status in ('approved', 'paid') then perform private.fail('削除できるのは承認前の申請だけです'); end if;
  update public.expense_requests set deleted_at = now(), updated_at = now() where id = p_id;
  perform private.write_audit_log(v_uid, 'expense.delete', 'expense_requests', p_id::text, to_jsonb(v), jsonb_build_object('reason', v_reason));
end $$;

-- 承認額と振込済み額から状態を決め直す（承認額の変更、振込、台帳の取消・訂正のあとに呼ぶ）
create function private.refresh_expense_status(p_id uuid, p_actor uuid, p_reason text) returns public.expense_status
language plpgsql security definer set search_path = '' as $$
declare v public.expense_requests; v_new public.expense_status;
begin
  select * into v from public.expense_requests where id = p_id for update;
  v_new := case when private.expense_paid_total(p_id) >= v.approved_amount then 'paid' else 'approved' end;
  if v_new <> v.status then
    update public.expense_requests set status = v_new, updated_at = now() where id = p_id;
    perform private.log_expense_event(p_id, v.status, v_new, p_actor, p_reason);
  end if;
  return v_new;
end $$;

create function public.change_approved_amount(p_id uuid, p_amount integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_expense(p_id);
  if v.status not in ('approved', 'paid') then perform private.fail('承認済みの申請だけ変更できます'); end if;
  if p_amount is null or p_amount <= 0 then perform private.fail('承認額を入力してください'); end if;
  if p_amount > v.requested_amount then perform private.fail('承認額は申請額を超えられません'); end if;
  if p_amount < private.expense_paid_total(p_id) then perform private.fail('すでに振り込んだ額より少なくできません'); end if;
  if p_amount = v.approved_amount then perform private.fail('金額が変わっていません'); end if;
  update public.expense_requests set approved_amount = p_amount, updated_at = now() where id = p_id;
  perform private.log_expense_event(p_id, v.status, v.status, v_uid, v_reason, v.approved_amount, p_amount);
  perform private.write_audit_log(v_uid, 'expense.change_amount', 'expense_requests', p_id::text,
    jsonb_build_object('approved_amount', v.approved_amount), jsonb_build_object('approved_amount', p_amount, 'reason', v_reason));
  -- 承認額を下げて振込済みになったときも、要件どおり「振込完了」を知らせる。それ以外はサイト内で知らせる
  if private.refresh_expense_status(p_id, v_uid, '承認額の変更') = 'paid' and v.status <> 'paid' then
    perform private.notify(v.applicant_id, 'expense_paid', '経費の振込が完了しました', '承認額が変更され、経費の振込が完了しました。', '/expenses/' || p_id, true);
  else
    perform private.notify(v.applicant_id, 'expense_amount_changed', '経費の承認額が変更されました', '経費の承認額が変更されました。申請の詳細で理由を確認してください。', '/expenses/' || p_id, false);
  end if;
end $$;

create function public.record_expense_payment(p_id uuid, p_paid_on date, p_amount integer, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.expense_requests; v_prev public.expense_payments; v_pay uuid; v_paid integer;
begin
  v := private.lock_expense(p_id);
  select * into v_prev from public.expense_payments where idempotency_key = p_key;
  if v_prev.id is not null then
    if v_prev.request_id = p_id and v_prev.amount = p_amount and v_prev.paid_on = p_paid_on then return; end if;
    perform private.fail('この振込はすでに記録されています。画面を更新してください');
  end if;
  if v.status <> 'approved' then perform private.fail('振込待ちの申請ではありません'); end if;
  if p_amount is null or p_amount <= 0 then perform private.fail('振込額を入力してください'); end if;
  if p_paid_on is null or p_paid_on > private.today() then perform private.fail('振込日は今日までの日付を入力してください'); end if;
  v_paid := private.expense_paid_total(p_id);
  if v_paid + p_amount > v.approved_amount then
    perform private.fail('振込額の合計が承認額を超えます（残り' || (v.approved_amount - v_paid) || '円）');
  end if;
  insert into public.expense_payments (request_id, paid_on, amount, recorded_by, idempotency_key)
  values (p_id, p_paid_on, p_amount, v_uid, p_key) returning id into v_pay;
  insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, expense_request_id, expense_payment_id, idempotency_key, created_by)
  values ('expense', p_amount, p_paid_on, v.used_on, 'expense_payment', v.expense_type_id, p_id, v_pay, 'payment:' || v_pay, v_uid);
  perform private.write_audit_log(v_uid, 'expense.payment', 'expense_requests', p_id::text,
    jsonb_build_object('paid_total', v_paid), jsonb_build_object('paid_total', v_paid + p_amount, 'amount', p_amount, 'paid_on', p_paid_on));
  if private.refresh_expense_status(p_id, v_uid, null) = 'paid' then
    perform private.notify(v.applicant_id, 'expense_paid', '経費の振込が完了しました', '経費の振込が完了しました。', '/expenses/' || p_id, true);
  else
    perform private.notify(v.applicant_id, 'expense_paid_partial', '経費の一部を振り込みました', '経費の一部を振り込みました。残りの振込をお待ちください。', '/expenses/' || p_id, true);
  end if;
end $$;
