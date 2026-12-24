-- #100 古い画像を保存先から外す：バックアップ済みの印、前年度の境目、権限、保管期間の削除との関係、差し替え
begin;
\ir _helpers.inc
select no_plan();
create function pg_temp.e(p text) returns uuid language sql as $$ select v from ctx where k = p $$;
create temp table paths (k text primary key, v text); grant all on paths to public;
create function pg_temp.p(p text) returns text language sql as $$ select v from paths where k = p $$;
-- 今年度（基準日の年度の判定は private.expired_images と同じ public.fiscal_year_of）
create function pg_temp.fy() returns integer language sql as $$ select public.fiscal_year_of(pg_temp.today()) $$;
create function pg_temp.archivable() returns text language sql as $$
  select coalesce(string_agg(k, ',' order by k), '') from paths where v in (select path from list_archivable_images()) $$;

-- 準備 -------------------------------------------------------------------------------------
-- 経費 old（前々年度の最終日）と prev（前年度の初日）。どちらも領収書を1枚
select pg_temp.login('m1');
insert into ctx select 'old', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1000, null);
insert into ctx select 'prev', save_expense(null, pg_temp.cat('expense_type', '館林訪問の交通費'), pg_temp.today(), null, null, 1000, null);
select pg_temp.logout();
update expense_requests set used_on = public.fiscal_year_end(pg_temp.fy() - 2) where id = pg_temp.e('old');
update expense_requests set used_on = public.fiscal_year_start(pg_temp.fy() - 1) where id = pg_temp.e('prev');
insert into paths values ('r_old', pg_temp.uid('m1') || '/' || pg_temp.e('old') || '/a.webp'), ('r_prev', pg_temp.uid('m1') || '/' || pg_temp.e('prev') || '/b.webp');
insert into ctx select 'r_old', register_receipt(pg_temp.uid('m1'), pg_temp.e('old'), pg_temp.p('r_old'), 'image/webp', 10, 'a.webp');
insert into ctx select 'r_prev', register_receipt(pg_temp.uid('m1'), pg_temp.e('prev'), pg_temp.p('r_prev'), 'image/webp', 10, 'b.webp');

-- 徴収（前々年度の活動日）の送金報告の画像、手動支出（前々年度の支払日）の領収書
select pg_temp.login('t1', 'aal2');
insert into ctx select 'c', create_collection(pg_temp.cat('collection_purpose', '館林訪問'), public.fiscal_year_end(pg_temp.fy() - 2), 500, 'PayPay: xxx', null, array[pg_temp.uid('m1')], 'archive-c');
insert into ctx select 'x', create_manual_entry('expense', pg_temp.cat('manual_expense', '会場費'), '教室', public.fiscal_year_end(pg_temp.fy() - 2), 5000, null, 'archive-x');
select pg_temp.logout();
insert into ctx select 'cm', id from collection_members where collection_request_id = pg_temp.e('c') and user_id = pg_temp.uid('m1');
insert into paths values ('p_old', pg_temp.uid('m1') || '/' || pg_temp.e('cm') || '/p.webp'), ('m_old', pg_temp.e('x') || '/m.webp');
select register_proof(pg_temp.uid('m1'), pg_temp.e('cm'), pg_temp.p('p_old'));
select register_manual_receipt(pg_temp.uid('t1'), pg_temp.e('x'), pg_temp.p('m_old'));

-- 権限 -------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'public.mark_images_backed_up(text[])', 'execute'), 'バックアップ済みの印はサーバー（service_role）が付けられる');
select ok(not has_function_privilege('authenticated', 'public.mark_images_backed_up(text[])', 'execute'), 'ログインした会員はバックアップ済みの印を付ける関数を呼べない');
select ok(not has_function_privilege('anon', 'public.list_archivable_images()', 'execute'), '未ログインは外せる画像の一覧を呼べない');
select ok(not has_function_privilege('authenticated', 'private.archivable_images()', 'execute'), '内部の一覧は直接呼べない');
select pg_temp.login('ad', 'aal2');
select throws_ok($$select mark_images_backed_up(array['receipts/x.jpg'])$$, '42501', null, '管理者もバックアップ済みの印は付けられない');
select pg_temp.login('t1', 'aal2');
select throws_ok($$select list_archivable_images()$$, '42501', null, '会計担当者は外せる画像の一覧を見られない');
select throws_ok($$select mark_images_archived(array[pg_temp.p('r_old')])$$, '42501', null, '会計担当者は画像を外した印を付けられない');
select pg_temp.login('ad');
select throws_ok($$select list_archivable_images()$$, '42501', null, 'aal1 の管理者は外せる画像の一覧を見られない');
select throws_ok($$select mark_images_archived(array[pg_temp.p('r_old')])$$, '42501', null, 'aal1 の管理者は画像を外した印を付けられない');

-- バックアップの前は外せない ---------------------------------------------------------------------
select pg_temp.login('ad', 'aal2');
select is(pg_temp.archivable(), '', 'バックアップ前の画像は、古くても外せる画像の一覧に出ない');
select is(mark_images_archived(array[pg_temp.p('r_old'), pg_temp.p('p_old'), pg_temp.p('m_old')]), 0, 'バックアップ前の画像には外した印を付けない');
select pg_temp.logout();
select is((select count(*)::int from audit_logs where action = 'images.archive'), 0, '何も外さなかったときは操作履歴に残さない');
select throws_ok($$update expense_receipts set archived_at = now() where id = pg_temp.e('r_old')$$, '23514', null, 'DB でも、バックアップ済みの印がない画像は外した印を付けられない');

-- バックアップ済みの印（service_role。テストでは postgres で呼ぶ） ---------------------------------------
select is(mark_images_backed_up(array[
  'receipts/' || pg_temp.p('r_old'), 'receipts/' || pg_temp.p('r_prev'), 'payment-proofs/' || pg_temp.p('p_old'), 'manual-receipts/' || pg_temp.p('m_old'),
  'receipts/unknown/x.webp', 'payment-proofs/' || pg_temp.p('r_old'), pg_temp.p('m_old')]), 4, 'バケットとパスが合う画像にだけ印を付け、知らないパスやバケット違いは無視する');
select ok((select backed_up_at is not null from expense_receipts where id = pg_temp.e('r_old'))
  and (select attachment_backed_up_at is not null from collection_members where id = pg_temp.e('cm'))
  and (select receipt_backed_up_at is not null from manual_expenses where id = pg_temp.e('x')), '3つの表のそれぞれに印が付く');
create temp table first_mark as select backed_up_at from expense_receipts where id = pg_temp.e('r_old');
select is(mark_images_backed_up(array['receipts/' || pg_temp.p('r_old')]), 0, '2回目は数えない（前に送った画像を毎週記録し直しても増えない）');
select is((select backed_up_at from expense_receipts where id = pg_temp.e('r_old')), (select backed_up_at from first_mark), '最初に記録した日時は変えない');

-- 前年度の境目 -------------------------------------------------------------------------------
select pg_temp.login('ad', 'aal2');
select is(pg_temp.archivable(), 'm_old,p_old,r_old', '前々年度の画像（経費・送金報告・手動支出）は外せる。前年度の初日の画像は外せない');
select ok((select bool_and(kind is not null and label like '%（%' and base_date is not null) from list_archivable_images()), '一覧には種類・表示名・基準日が入る');
select is(mark_images_archived(array[pg_temp.p('r_old'), pg_temp.p('r_prev'), pg_temp.p('p_old'), 'unknown/x.webp']), 2, '外せる画像にだけ外した印を付ける（前年度の画像と知らないパスは無視する）');
select is(pg_temp.archivable(), 'm_old', '外した画像は一覧から消える');
select pg_temp.logout();
select ok((select archived_at is not null from expense_receipts where id = pg_temp.e('r_old')), '経費の領収書に外した日時が入る');
select ok((select attachment_archived_at is not null from collection_members where id = pg_temp.e('cm')), '送金報告の画像に外した日時が入る');
select is((select archived_at from expense_receipts where id = pg_temp.e('r_prev')), null, '前年度の画像は外れない');
select is((select (after ->> 'count') from audit_logs where action = 'images.archive'), '2', '外した件数が操作履歴（images.archive）に残る');
select ok((select storage_path = pg_temp.p('r_old') and original_name = 'a.webp' from expense_receipts where id = pg_temp.e('r_old')), '外しても記録（パス・ファイル名）は残る');
select pg_temp.login('m1');
select is((select archived_at is not null from expense_receipts where id = pg_temp.e('r_old')), true, '本人は自分の領収書が外されたことを読める（画面に「控えに保管中」と出すため）');
select pg_temp.login('m2');
select is((select count(*)::int from expense_receipts where id = pg_temp.e('r_old')), 0, 'ほかの会員は読めない');
select pg_temp.logout();

-- 差し替えで印が消える -------------------------------------------------------------------------
insert into paths values ('p_new', pg_temp.uid('m1') || '/' || pg_temp.e('cm') || '/p2.webp');
select is(register_proof(pg_temp.uid('m1'), pg_temp.e('cm'), pg_temp.p('p_new')), pg_temp.p('p_old'), '送金報告の画像を差し替えると、前の画像のパスが返る');
select is((select attachment_backed_up_at from collection_members where id = pg_temp.e('cm')), null, '差し替えると、バックアップ済みの印が消える（新しい画像はまだ送っていない）');
select is((select attachment_archived_at from collection_members where id = pg_temp.e('cm')), null, '差し替えると、外した印も消える（新しい画像は保存先にある）');
select pg_temp.login('ad', 'aal2');
select is(pg_temp.archivable(), 'm_old', '差し替えた画像は、バックアップされるまで外せない');
select pg_temp.logout();
select is(mark_images_backed_up(array['payment-proofs/' || pg_temp.p('p_new')]), 1, '差し替えた画像も、次のバックアップで印が付く');
select pg_temp.login('ad', 'aal2');
select is(pg_temp.archivable(), 'm_old,p_new', '印が付けば、また外せる');
select pg_temp.logout();

-- 保管期間の削除との関係：外した画像も期間を過ぎれば一覧に出て、削除済みになる -------------------------------
update expense_requests set used_on = '2015-05-01' where id = pg_temp.e('old');
select pg_temp.login('ad', 'aal2');
select ok(exists (select 1 from list_expired_images() where path = pg_temp.p('r_old')), '外した画像も、保管期間を過ぎれば削除の一覧に出る');
select is(mark_images_purged(array[pg_temp.p('r_old')]), 1, '外した画像にも削除済みの印を付けられる');
select pg_temp.logout();
select ok((select purged_at is not null and archived_at is not null from expense_receipts where id = pg_temp.e('r_old')), '削除済みと外した日時の両方が残る');
select pg_temp.login('ad', 'aal2');
select is((select count(*)::int from list_expired_images() where path = pg_temp.p('r_old')), 0, '削除済みの画像は削除の一覧から消える');
select pg_temp.logout();
-- 削除済み（まだ外していない）画像は外せない
update manual_expenses set receipt_purged_at = now() where id = pg_temp.e('x');
select pg_temp.login('ad', 'aal2');
select is(pg_temp.archivable(), 'p_new', '削除済みの画像は外せる画像の一覧に出ない');
select is(mark_images_archived(array[pg_temp.p('m_old')]), 0, '削除済みの画像には外した印を付けない');
select pg_temp.logout();

select * from finish();
rollback;
