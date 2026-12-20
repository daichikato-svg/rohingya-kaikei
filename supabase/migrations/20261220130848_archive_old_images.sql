-- #100 古い画像を保存先から外す（docs/db-design.md「古い画像を保存先から外す」。2026-12-20 確定）
-- 保存先（Supabase Storage）には今年度と前年度の画像だけを置き、それより古い画像は B2 のバックアップにだけ残す。
-- 外すのは、B2 に送ったことを確かめた（backed_up_at が入った）画像だけ。

-- テーブル -------------------------------------------------------------------
alter table public.expense_receipts
  add column backed_up_at timestamptz,
  add column archived_at timestamptz,
  add constraint archived_after_backup check (archived_at is null or backed_up_at is not null);
alter table public.collection_members
  add column attachment_backed_up_at timestamptz,
  add column attachment_archived_at timestamptz,
  add constraint attachment_archived_after_backup check (attachment_archived_at is null or attachment_backed_up_at is not null);
alter table public.manual_expenses
  add column receipt_backed_up_at timestamptz,
  add column receipt_archived_at timestamptz,
  add constraint receipt_archived_after_backup check (receipt_archived_at is null or receipt_backed_up_at is not null);

-- 送金報告の画像の差し替え：新しい画像はまだ B2 に送っておらず、保存先にあるので、2つの印を消す ---------
-- （20261218000500_collections_ledger.sql の定義から、update の2列だけを足した）
create or replace function public.register_proof(p_actor uuid, p_id uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  perform public.can_attach_proof(p_actor, p_id);
  if p_path not like p_actor || '/' || p_id || '/%' then perform private.fail('保存先が正しくありません'); end if;
  select report_attachment_path into v_old from public.collection_members where id = p_id for update;
  update public.collection_members set report_attachment_path = p_path, attachment_purged_at = null,
    attachment_backed_up_at = null, attachment_archived_at = null where id = p_id;
  return v_old;
end $$;

-- 週1回のバックアップ：B2 に置いたことを確かめた画像に印を付ける ----------------------------------
-- p_paths は「バケット/パス」（B2 のオブジェクト名と同じ形）。知らないパスと、印が付いているものは数えない
create function public.mark_images_backed_up(p_paths text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_count integer := 0; v_n integer;
begin
  update public.expense_receipts set backed_up_at = now()
  where backed_up_at is null and storage_path = any (select substr(k, length('receipts/') + 1) from unnest(p_paths) k where k like 'receipts/%');
  get diagnostics v_n = row_count; v_count := v_count + v_n;
  update public.collection_members set attachment_backed_up_at = now()
  where attachment_backed_up_at is null and report_attachment_path = any (select substr(k, length('payment-proofs/') + 1) from unnest(p_paths) k where k like 'payment-proofs/%');
  get diagnostics v_n = row_count; v_count := v_count + v_n;
  update public.manual_expenses set receipt_backed_up_at = now()
  where receipt_backed_up_at is null and receipt_path = any (select substr(k, length('manual-receipts/') + 1) from unnest(p_paths) k where k like 'manual-receipts/%');
  get diagnostics v_n = row_count; v_count := v_count + v_n;
  return v_count;
end $$;

-- 保存先から外せる画像：基準日（private.expired_images と同じ）の年度が前年度より前で、B2 に送ってあり、
-- まだ外しても消してもいないもの
create function private.archivable_images() returns table (bucket text, path text, kind text, label text, base_date date)
language sql stable security definer set search_path = '' as $$
  select i.* from (
    select 'receipts'::text, e.storage_path, 'receipt'::text, '経費の領収書（' || p.full_name || '）', coalesce(r.used_on, r.created_at::date)
    from public.expense_receipts e join public.expense_requests r on r.id = e.request_id join public.profiles p on p.id = r.applicant_id
    where e.backed_up_at is not null and e.archived_at is null and e.purged_at is null
    union all
    select 'payment-proofs', m.report_attachment_path, 'proof', '送金報告の画像（' || p.full_name || '）', c.activity_date
    from public.collection_members m join public.collection_requests c on c.id = m.collection_request_id join public.profiles p on p.id = m.user_id
    where m.report_attachment_path is not null and m.attachment_backed_up_at is not null and m.attachment_archived_at is null and m.attachment_purged_at is null
    union all
    select 'manual-receipts', x.receipt_path, 'manual', '手動支出の領収書（' || x.title || '）', x.paid_on
    from public.manual_expenses x
    where x.receipt_path is not null and x.receipt_backed_up_at is not null and x.receipt_archived_at is null and x.receipt_purged_at is null
  ) i (bucket, path, kind, label, base_date)
  where public.fiscal_year_of(i.base_date) < public.fiscal_year_of(private.today()) - 1
$$;

create function public.list_archivable_images() returns table (bucket text, path text, kind text, label text, base_date date)
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  return query select * from private.archivable_images() a order by a.base_date limit 500;
end $$;

-- Storage から消した後に呼ぶ。外せる画像（上の条件）にだけ印を付ける
create function public.mark_images_archived(p_paths text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_admin(); v_paths text[];
begin
  select array_agg(path) into v_paths from private.archivable_images() where path = any (p_paths);
  if v_paths is null then return 0; end if;
  update public.expense_receipts set archived_at = now() where storage_path = any (v_paths);
  update public.collection_members set attachment_archived_at = now() where report_attachment_path = any (v_paths);
  update public.manual_expenses set receipt_archived_at = now() where receipt_path = any (v_paths);
  perform private.write_audit_log(v_uid, 'images.archive', 'storage', null, null, jsonb_build_object('count', cardinality(v_paths)));
  return cardinality(v_paths);
end $$;

-- 保管期間を過ぎた画像の削除（private.expired_images・mark_images_purged）は変えない。
-- どちらも purged_at だけを見るので、外した画像も対象に入り、記録の上で「削除済み」になる。
-- Storage にはもうないので、アプリが消そうとしても何も起きない。B2 からはライフサイクルの規則で消える。

-- 権限 ---------------------------------------------------------------------
revoke execute on function public.register_proof(uuid, uuid, text), public.mark_images_backed_up(text[]),
  public.list_archivable_images(), public.mark_images_archived(text[]) from public, anon, authenticated;
revoke execute on function private.archivable_images() from public;
grant execute on function public.register_proof(uuid, uuid, text), public.mark_images_backed_up(text[]) to service_role;
grant execute on function public.list_archivable_images(), public.mark_images_archived(text[]) to authenticated;
