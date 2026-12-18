-- 500円徴収と会計台帳

create function private.lock_collection(p_id uuid) returns public.collection_requests
language plpgsql security definer set search_path = '' as $$
declare v public.collection_requests;
begin
  select * into v from public.collection_requests where id = p_id and deleted_at is null for update;
  if v.id is null then perform private.fail('徴収依頼が見つかりません'); end if;
  return v;
end $$;

create function private.add_collection_members(p_id uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  for v in select distinct u from unnest(p_users) u
           where not exists (select 1 from public.collection_members where collection_request_id = p_id and user_id = u) loop
    if not exists (select 1 from public.profiles where id = v and status = 'active') then
      perform private.fail('利用中でない会員は対象にできません');
    end if;
    insert into public.collection_members (collection_request_id, user_id) values (p_id, v);
    perform private.notify(v, 'collection_created', '新しい徴収依頼があります', '新しい徴収依頼が届きました。内容と送金先を確認してください。', '/collections', true);
  end loop;
end $$;

create function public.create_collection(p_purpose uuid, p_date date, p_amount integer, p_remit_to text, p_note text, p_users uuid[], p_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 1));
  select id into v_id from public.collection_requests where idempotency_key = p_key;
  if v_id is not null then return v_id; end if;
  perform private.require_category(p_purpose, 'collection_purpose');
  if coalesce(cardinality(p_users), 0) = 0 then perform private.fail('対象者を1人以上選んでください'); end if;
  if private.clean(p_remit_to) is null then perform private.fail('送金先を入力してください'); end if;
  insert into public.collection_requests (purpose_id, activity_date, amount_per_person, remit_to, note, idempotency_key, created_by)
  values (p_purpose, p_date, p_amount, private.clean(p_remit_to), private.clean(p_note), p_key, v_uid) returning id into v_id;
  perform private.add_collection_members(v_id, p_users);
  perform private.write_audit_log(v_uid, 'collection.create', 'collection_requests', v_id::text, null,
    jsonb_build_object('activity_date', p_date, 'amount_per_person', p_amount, 'members', cardinality(p_users)));
  return v_id;
end $$;

create function private.assert_no_confirmed(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.collection_members where collection_request_id = p_id for update;
  if exists (select 1 from public.collection_members where collection_request_id = p_id and status = 'confirmed') then
    perform private.fail('入金確認済みの会員がいるため変更できません。誤りは台帳の取消・訂正で直してください');
  end if;
end $$;

create function public.update_collection(p_id uuid, p_purpose uuid, p_date date, p_amount integer, p_remit_to text, p_note text, p_users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.collection_requests;
begin
  v := private.lock_collection(p_id);
  perform private.assert_no_confirmed(p_id);
  if p_purpose <> v.purpose_id then perform private.require_category(p_purpose, 'collection_purpose'); end if;
  if coalesce(cardinality(p_users), 0) = 0 then perform private.fail('対象者を1人以上選んでください'); end if;
  if private.clean(p_remit_to) is null then perform private.fail('送金先を入力してください'); end if;
  if exists (select 1 from public.collection_members where collection_request_id = p_id and user_id <> all (p_users) and status <> 'unpaid') then
    perform private.fail('送金報告済みの会員は対象から外せません。先に未払いに戻してください');
  end if;
  if exists (select 1 from public.collection_members m join public.accounting_transactions t on t.collection_member_id = m.id
             where m.collection_request_id = p_id and m.user_id <> all (p_users)) then
    perform private.fail('会計台帳に記録がある会員は対象から外せません');
  end if;
  delete from public.collection_members where collection_request_id = p_id and user_id <> all (p_users);
  update public.collection_requests set purpose_id = p_purpose, activity_date = p_date, amount_per_person = p_amount,
    remit_to = private.clean(p_remit_to), note = private.clean(p_note), updated_at = now() where id = p_id;
  perform private.add_collection_members(p_id, p_users);
  perform private.write_audit_log(v_uid, 'collection.update', 'collection_requests', p_id::text,
    jsonb_build_object('activity_date', v.activity_date, 'amount_per_person', v.amount_per_person),
    jsonb_build_object('activity_date', p_date, 'amount_per_person', p_amount, 'members', cardinality(p_users)));
end $$;

create function public.delete_collection(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.collection_requests;
begin
  v := private.lock_collection(p_id);
  perform private.assert_no_confirmed(p_id);
  update public.collection_requests set deleted_at = now() where id = p_id;
  perform private.write_audit_log(v_uid, 'collection.delete', 'collection_requests', p_id::text,
    jsonb_build_object('activity_date', v.activity_date, 'amount_per_person', v.amount_per_person));
end $$;

-- 会員の送金報告 -------------------------------------------------------------
-- 依頼 → 会員の順にロックする（編集・削除と同じ順番にしてデッドロックを防ぐ）
create function private.lock_collection_member(p_id uuid) returns public.collection_members
language plpgsql security definer set search_path = '' as $$
declare v public.collection_members;
begin
  perform private.lock_collection((select collection_request_id from public.collection_members where id = p_id));
  select * into v from public.collection_members where id = p_id for update;
  if v.id is null then perform private.fail('徴収の対象が見つかりません'); end if;
  return v;
end $$;

create function public.report_collection_payment(p_id uuid, p_paid_on date, p_method public.payment_method, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_member(); v public.collection_members; v_name text;
begin
  if not exists (select 1 from public.collection_members where id = p_id and user_id = v_uid) then perform private.fail('徴収の対象が見つかりません'); end if;
  v := private.lock_collection_member(p_id);
  if v.status = 'reported' then return; end if;
  if v.status <> 'unpaid' then perform private.fail('すでに確認済みです'); end if;
  if p_method is null then perform private.fail('支払い方法を選んでください'); end if;
  if p_paid_on is null or p_paid_on > private.today() then perform private.fail('送金日は今日までの日付を入力してください'); end if;
  perform private.enforce_rate_limit(v_uid, 'collection.report', 30);
  update public.collection_members set status = 'reported', reported_at = now(), reported_paid_on = p_paid_on,
    payment_method = p_method, report_note = private.clean(p_note), returned_reason = null where id = p_id;
  perform private.write_audit_log(v_uid, 'collection.report', 'collection_members', p_id::text,
    '{"status":"unpaid"}', jsonb_build_object('status', 'reported', 'paid_on', p_paid_on, 'method', p_method));
  select full_name into v_name from public.profiles where id = v_uid;
  perform private.notify_treasurers(v_uid, 'collection_reported', '送金報告がありました', v_name || 'さんから送金報告が届きました。', '/treasury/collections/' || v.collection_request_id, false);
end $$;

create function public.can_attach_proof(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.collection_members m join public.profiles p on p.id = m.user_id
                 join public.collection_requests c on c.id = m.collection_request_id
                 where m.id = p_id and m.user_id = p_actor and m.status = 'unpaid' and p.status = 'active' and c.deleted_at is null) then
    perform private.fail('この徴収には添付できません');
  end if;
end $$;

-- 差し替え前のファイルのパスを返す（サーバーが削除する）
create function public.register_proof(p_actor uuid, p_id uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform public.can_attach_proof(p_actor, p_id);
  if p_path not like p_actor || '/' || p_id || '/%' then perform private.fail('保存先が正しくありません'); end if;
  select report_attachment_path into v_old from public.collection_members where id = p_id for update;
  update public.collection_members set report_attachment_path = p_path, attachment_purged_at = null where id = p_id;
  return v_old;
end $$;

-- 入金確認 -------------------------------------------------------------------
create function public.confirm_collection_payment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.collection_members; c public.collection_requests; v_gen smallint;
begin
  v := private.lock_collection_member(p_id);
  if v.status = 'confirmed' then return; end if;
  select * into c from public.collection_requests where id = v.collection_request_id;
  update public.collection_members set status = 'confirmed', confirmed_at = now(), confirmed_by = v_uid, returned_reason = null where id = p_id;
  -- 取り消した回数 + 1。取り消していないのに2回計上しようとすると一意制約に当たる
  select count(*) + 1 into v_gen from public.accounting_transactions t
    where t.collection_member_id = p_id and t.source = 'reversal'
      and not exists (select 1 from public.accounting_transactions k where k.reverses_id = t.reverses_id and k.source = 'correction');
  insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, collection_request_id, collection_member_id, generation, idempotency_key, created_by)
  values ('income', c.amount_per_person, private.today(), c.activity_date, 'collection', c.purpose_id, c.id, p_id, v_gen, 'collection:' || p_id || ':' || v_gen, v_uid);
  perform private.write_audit_log(v_uid, 'collection.confirm', 'collection_members', p_id::text,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'confirmed', 'amount', c.amount_per_person));
  perform private.notify(v.user_id, 'collection_confirmed', '入金を確認しました', '徴収の入金を確認しました。ありがとうございました。', '/collections/' || p_id, false);
end $$;

create function public.return_collection_payment(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v public.collection_members; v_reason text := private.require_reason(p_reason);
begin
  v := private.lock_collection_member(p_id);
  if v.status <> 'reported' then perform private.fail('送金報告済みの会員だけ未払いに戻せます'); end if;
  update public.collection_members set status = 'unpaid', returned_reason = v_reason where id = p_id;
  perform private.write_audit_log(v_uid, 'collection.return', 'collection_members', p_id::text,
    '{"status":"reported"}', jsonb_build_object('status', 'unpaid', 'reason', v_reason));
  perform private.notify(v.user_id, 'collection_returned', '入金を確認できませんでした', '送金報告が未払いに戻されました。理由を確認してください。', '/collections/' || p_id, false);
end $$;

-- 手動の収入・支出 -----------------------------------------------------------
create function public.create_manual_entry(p_direction public.txn_direction, p_category uuid, p_title text, p_date date, p_amount integer, p_note text, p_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_id uuid; v_prev public.accounting_transactions;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_key, 2));
  -- 二重送信なら前の登録を返す。同じキーで内容が違うときは、別の登録を黙って捨てないよう失敗にする
  select * into v_prev from public.accounting_transactions where idempotency_key = 'manual:' || p_key;
  if v_prev.id is not null then
    if v_prev.direction = p_direction and v_prev.amount = p_amount and v_prev.txn_date = p_date and v_prev.category_id = p_category
       and coalesce(
         (select title = private.clean(p_title) and note is not distinct from private.clean(p_note) from public.income_records where id = v_prev.income_record_id),
         (select title = private.clean(p_title) and note is not distinct from private.clean(p_note) from public.manual_expenses where id = v_prev.manual_expense_id),
         false) then
      return coalesce(v_prev.income_record_id, v_prev.manual_expense_id);
    end if;
    perform private.fail('この登録はすでに記録されています。画面を更新して入力し直してください');
  end if;
  perform private.require_category(p_category, case p_direction when 'income' then 'income'::public.category_kind else 'manual_expense' end);
  if private.clean(p_title) is null then perform private.fail('詳細名を入力してください'); end if;
  if p_amount is null or p_amount <= 0 then perform private.fail('金額を入力してください'); end if;
  if p_date is null or p_date > private.today() then perform private.fail('今日までの日付を入力してください'); end if;
  if p_direction = 'income' then
    insert into public.income_records (category_id, title, received_on, amount, note, created_by)
    values (p_category, private.clean(p_title), p_date, p_amount, private.clean(p_note), v_uid) returning id into v_id;
  else
    insert into public.manual_expenses (category_id, title, paid_on, amount, note, created_by)
    values (p_category, private.clean(p_title), p_date, p_amount, private.clean(p_note), v_uid) returning id into v_id;
  end if;
  insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, income_record_id, manual_expense_id, idempotency_key, created_by)
  values (p_direction, p_amount, p_date, p_date, case p_direction when 'income' then 'manual_income'::public.txn_source else 'manual_expense' end, p_category,
          case when p_direction = 'income' then v_id end, case when p_direction = 'expense' then v_id end, 'manual:' || p_key, v_uid);
  perform private.write_audit_log(v_uid, case p_direction when 'income' then 'ledger.income' else 'ledger.expense' end,
    case p_direction when 'income' then 'income_records' else 'manual_expenses' end, v_id::text, null,
    jsonb_build_object('title', private.clean(p_title), 'date', p_date, 'amount', p_amount));
  return v_id;
end $$;

create function public.register_manual_receipt(p_actor uuid, p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id
                 where p.id = p_actor and p.status = 'active' and r.role in ('treasurer', 'admin')) then
    perform private.fail('会計担当者の権限が必要です');
  end if;
  if p_path not like p_id || '/%' then perform private.fail('保存先が正しくありません'); end if;
  update public.manual_expenses set receipt_path = p_path where id = p_id and receipt_path is null;
  if not found then perform private.fail('領収書はすでに添付されています'); end if;
end $$;

create function public.is_registered_file(p_kind text, p_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'receipt' then exists (select 1 from public.expense_receipts where storage_path = p_path)
    when 'proof' then exists (select 1 from public.collection_members where report_attachment_path = p_path)
    else exists (select 1 from public.manual_expenses where receipt_path = p_path) end
$$;

-- 取消・訂正 -----------------------------------------------------------------
create function private.reverse_txn(p_id uuid, p_reason text, p_actor uuid) returns public.accounting_transactions
language plpgsql security definer set search_path = '' as $$
declare t public.accounting_transactions;
begin
  -- 業務データ → 台帳の順にロックする（振込・入金確認と同じ順番）
  select * into t from public.accounting_transactions where id = p_id;
  if t.id is null then perform private.fail('取引が見つかりません'); end if;
  if t.source = 'reversal' then perform private.fail('取消の取引は取り消せません'); end if;
  if t.expense_request_id is not null then perform 1 from public.expense_requests where id = t.expense_request_id for update; end if;
  if t.collection_member_id is not null then
    perform 1 from public.collection_requests where id = t.collection_request_id for update;
    perform 1 from public.collection_members where id = t.collection_member_id for update;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 3));
  if exists (select 1 from public.accounting_transactions where reverses_id = p_id) then perform private.fail('この取引はすでに取消・訂正されています'); end if;
  insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, income_record_id, manual_expense_id,
    expense_request_id, expense_payment_id, collection_request_id, collection_member_id, generation, reverses_id, reason, idempotency_key, created_by)
  values (t.direction, t.amount, t.txn_date, t.activity_date, 'reversal', t.category_id, t.income_record_id, t.manual_expense_id,
    t.expense_request_id, t.expense_payment_id, t.collection_request_id, t.collection_member_id, t.generation, t.id, p_reason, 'reversal:' || t.id, p_actor);
  return t;
end $$;

create function public.reverse_transaction(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_reason text := private.require_reason(p_reason); t public.accounting_transactions; v_user uuid;
begin
  t := private.reverse_txn(p_id, v_reason, v_uid);
  if t.expense_request_id is not null then
    perform private.refresh_expense_status(t.expense_request_id, v_uid, '振込の取消：' || left(v_reason, 480));
    perform private.notify((select applicant_id from public.expense_requests where id = t.expense_request_id), 'expense_payment_changed',
      '経費の振込の記録が取り消されました', '経費の振込の記録が取り消されました。申請の詳細で振込額を確認してください。', '/expenses/' || t.expense_request_id, true);
  end if;
  if t.collection_member_id is not null then
    update public.collection_members set status = 'unpaid', confirmed_at = null, confirmed_by = null, returned_reason = v_reason
      where id = t.collection_member_id returning user_id into v_user;
    perform private.notify(v_user, 'collection_returned', '入金確認が取り消されました', '徴収の入金確認が取り消され、未払いに戻りました。理由を確認してください。', '/collections/' || t.collection_member_id, false);
  end if;
  perform private.write_audit_log(v_uid, 'ledger.reverse', 'accounting_transactions', p_id::text,
    jsonb_build_object('amount', t.amount, 'date', t.txn_date), jsonb_build_object('amount', 0, 'reason', v_reason));
end $$;

create function public.correct_transaction(p_id uuid, p_amount integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_treasurer(); v_reason text := private.require_reason(p_reason); t public.accounting_transactions; v_approved integer;
begin
  if p_amount is null or p_amount <= 0 then perform private.fail('正しい金額を入力してください（0円にする場合は取消を使います）'); end if;
  t := private.reverse_txn(p_id, v_reason, v_uid);
  if p_amount = t.amount then perform private.fail('金額が変わっていません'); end if;
  if t.expense_request_id is not null then
    select approved_amount into v_approved from public.expense_requests where id = t.expense_request_id;
    if private.expense_paid_total(t.expense_request_id) + p_amount > v_approved then perform private.fail('振込額の合計が承認額を超えます'); end if;
  end if;
  insert into public.accounting_transactions (direction, amount, txn_date, activity_date, source, category_id, income_record_id, manual_expense_id,
    expense_request_id, expense_payment_id, collection_request_id, collection_member_id, generation, reverses_id, reason, idempotency_key, created_by)
  values (t.direction, p_amount, t.txn_date, t.activity_date, 'correction', t.category_id, t.income_record_id, t.manual_expense_id,
    t.expense_request_id, t.expense_payment_id, t.collection_request_id, t.collection_member_id, t.generation, t.id, v_reason, 'correction:' || t.id, v_uid);
  if t.expense_request_id is not null then
    perform private.refresh_expense_status(t.expense_request_id, v_uid, '振込の訂正：' || left(v_reason, 480));
    perform private.notify((select applicant_id from public.expense_requests where id = t.expense_request_id), 'expense_payment_changed',
      '経費の振込額が訂正されました', '経費の振込の記録が訂正されました。申請の詳細で振込額を確認してください。', '/expenses/' || t.expense_request_id, true);
  end if;
  perform private.write_audit_log(v_uid, 'ledger.correct', 'accounting_transactions', p_id::text,
    jsonb_build_object('amount', t.amount, 'date', t.txn_date), jsonb_build_object('amount', p_amount, 'reason', v_reason));
end $$;
