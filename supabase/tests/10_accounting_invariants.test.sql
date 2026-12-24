-- 会計の正しさ：擬似乱数（setseed で固定）で3年分の操作を作り、台帳とすべての集計の DB 関数が、
-- テストの中で別に持った「期待値の帳簿」（model）と一致することを確かめる。
-- 操作：手動の収入・支出、経費の申請・承認（減額）・差し戻し・分割振込・承認額の変更・承認後の取消、
--       徴収の作成・送金報告・入金確認・差し戻し、台帳の取消・訂正（元の月で計上）、二重送信
-- private.today() はこのトランザクションの中だけ差し替える（ROLLBACK で元に戻る）
begin;
\ir _helpers.inc
select no_plan();
select is((select count(*)::int from accounting_transactions), 0, '前提：台帳は空（supabase db reset 直後に実行する）');

create or replace function private.today() returns date language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('test.today', true), '')::date, (now() at time zone 'Asia/Tokyo')::date)
$$;

-- 架空の会員を10人足す（経費の申請者と徴収の対象者）
create function pg_temp.xid(i int) returns uuid language sql immutable as $$ select ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid $$;
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.xid(i), 'authenticated', 'authenticated', 'pgtap-x' || i || '@keio.jp', now(), jsonb_build_object('full_name', '架空 ' || i)
from generate_series(1, 10) i;
create function pg_temp.login_id(p uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated', 'aal', p_aal)::text, true);
end $$;
create temp table people (id uuid primary key);
insert into people select pg_temp.uid('m1') union all select pg_temp.uid('m2') union all select pg_temp.xid(i) from generate_series(1, 10) i;
grant all on people to public;
do $$ declare v uuid; begin
  for v in select id from people loop
    perform pg_temp.login_id(v);
    perform public.save_my_bank_account(repeat('A', 60), 1::smallint, '1234');
  end loop;
  -- 最初の年度だけ期首残高を登録する（以降の年度は前年度末を引き継ぐので、どの期間でも「期首＋純額＝期末」になる）
  perform pg_temp.login('t1', 'aal2');
  perform public.set_opening_balance(2024, 1000000, '架空の期首残高');
  perform pg_temp.logout();
end $$;

-- 期待値の帳簿 -------------------------------------------------------------------
-- 乱数で選ぶときの並び順は、作った順（ord）にする（ID は実行ごとに変わるので、ID 順だと毎回違う場面になる）
-- ent：台帳の行（取消・訂正の対象になりうるもの）。entity は「1件の取引」の単位（訂正しても同じ）
create temp table ent (txn_id uuid primary key, entity uuid not null, kind text not null, direction public.txn_direction not null, amount integer not null,
  txn_date date not null, activity_date date not null, category uuid not null, request uuid, collection uuid, cmember uuid, closed boolean not null default false, ord integer not null);
-- model：お金の動き。取消・訂正は元の取引の日付でマイナス・プラスを足す
create temp table model (entity uuid not null, kind text not null, direction public.txn_direction not null, amount integer not null,
  txn_date date not null, activity_date date not null, category uuid not null, request uuid, collection uuid);
create temp table reqs (id uuid primary key, applicant uuid, type uuid, used_on date, requested integer, approved integer, status text, deleted boolean not null default false, ord integer);
create temp table cols (id uuid primary key, purpose uuid, activity_date date, amount integer);
create temp table colm (id uuid primary key, collection uuid, user_id uuid, status text, ord integer);
create temp table errs (step integer, op text, msg text);
create temp table ops (op text);
grant all on ent, model, reqs, cols, colm, errs, ops to public;

create function pg_temp.rint(lo integer, hi integer) returns integer language sql volatile as $$ select lo + floor(random() * (hi - lo + 1))::integer $$;
create function pg_temp.pick_cat(p_kind text) returns uuid language sql volatile as $$
  select id from public.categories where kind = p_kind::public.category_kind and is_active order by sort_order, name
  offset floor(random() * (select count(*) from public.categories where kind = p_kind::public.category_kind and is_active)) limit 1
$$;
create function pg_temp.add_txn(p_txn uuid, p_entity uuid, p_kind text, p_dir public.txn_direction, p_amount integer, p_date date, p_act date,
  p_cat uuid, p_req uuid, p_col uuid, p_cm uuid) returns void language sql as $$
  insert into ent values (p_txn, p_entity, p_kind, p_dir, p_amount, p_date, p_act, p_cat, p_req, p_col, p_cm, false, (select coalesce(max(ord), 0) + 1 from ent));
  insert into model values (p_entity, p_kind, p_dir, p_amount, p_date, p_act, p_cat, p_req, p_col);
$$;
create function pg_temp.paid(p_req uuid) returns integer language sql as $$ select coalesce(sum(amount), 0)::integer from model where request = p_req $$;
create function pg_temp.refresh_req(p_req uuid) returns void language sql as $$
  update reqs set status = case when pg_temp.paid(id) >= approved then 'paid' else 'approved' end where id = p_req and status in ('approved', 'paid')
$$;

-- 操作を作る ---------------------------------------------------------------------
select setseed(0.2026);
do $$
declare
  t1 uuid := pg_temp.uid('t1'); v_start date := '2024-04-01'; n integer := 600;
  i integer; d date; dd date; r float; v_op text; v_id uuid; v_key text; v_amt integer; v_req integer; v_rev integer; v_txn uuid;
  v_cat uuid; v_who uuid; v_paid integer; v_cap integer; v_users uuid[]; x record; c record;
begin
  for i in 1..n loop
    perform pg_temp.logout();
    delete from private.rate_limit_events;  -- 回数の上限はこのテストの対象外
    d := v_start + (i * 1094 / n);           -- 2024-04-01 から 2027-03-31 まで日付を進める
    perform set_config('test.today', d::text, true);
    r := random();
    v_op := case when r < 0.16 then 'income' when r < 0.27 then 'manual_expense' when r < 0.48 then 'expense' when r < 0.64 then 'payment'
                 when r < 0.71 then 'collection' when r < 0.86 then 'collection_member' when r < 0.91 then 'reverse' when r < 0.96 then 'correct'
                 when r < 0.98 then 'change_amount' else 'cancel_approved' end;
    begin
      if v_op in ('income', 'manual_expense') then
        perform pg_temp.login_id(t1, 'aal2');
        v_key := 'sim-' || i; v_amt := pg_temp.rint(1, 200000); dd := greatest(v_start, d - pg_temp.rint(0, 20));
        v_cat := pg_temp.pick_cat(case v_op when 'income' then 'income' else 'manual_expense' end);
        perform public.create_manual_entry(case v_op when 'income' then 'income' else 'expense' end::public.txn_direction, v_cat, '架空' || i, dd, v_amt, null, v_key);
        if random() < 0.15 then -- 二重送信
          perform public.create_manual_entry(case v_op when 'income' then 'income' else 'expense' end::public.txn_direction, v_cat, '架空' || i, dd, v_amt, null, v_key);
          insert into ops values ('resend');
        end if;
        select id into strict v_txn from public.accounting_transactions where idempotency_key = 'manual:' || v_key;
        perform pg_temp.add_txn(v_txn, v_txn, v_op, case v_op when 'income' then 'income' else 'expense' end::public.txn_direction, v_amt, dd, dd, v_cat, null, null, null);

      elsif v_op = 'expense' then
        v_who := (select id from people order by id offset pg_temp.rint(0, 11) limit 1);
        perform pg_temp.login_id(v_who);
        dd := greatest(v_start, d - pg_temp.rint(0, 60)); v_req := pg_temp.rint(100, 60000); v_cat := pg_temp.pick_cat('expense_type');
        v_id := public.save_expense(null, v_cat, dd, '架空のプロジェクト', '架空の内容', v_req, null);
        perform public.submit_expense(v_id);
        insert into reqs values (v_id, v_who, v_cat, dd, v_req, null, 'submitted', false, i);
        perform pg_temp.login_id(t1, 'aal2');
        r := random();
        if r < 0.8 then
          v_amt := case when random() < 0.7 then v_req else pg_temp.rint(1, v_req) end;
          select max(revision_no) into v_rev from public.expense_request_revisions where request_id = v_id;
          perform public.approve_expense(v_id, v_amt, case when v_amt < v_req then '減額' end, v_rev);
          update reqs set approved = v_amt, status = 'approved' where id = v_id;
          if v_amt < v_req then insert into ops values ('reduced'); end if;
        elsif r < 0.9 then
          perform public.return_expense(v_id, '架空の差し戻し');
          update reqs set status = 'returned' where id = v_id;
          insert into ops values ('expense_returned');
        end if;

      elsif v_op = 'payment' then
        perform pg_temp.login_id(t1, 'aal2');
        select * into x from reqs where status = 'approved' and not deleted order by ord offset pg_temp.rint(0, greatest((select count(*)::int from reqs where status = 'approved' and not deleted) - 1, 0)) limit 1;
        if x.id is not null then
          v_paid := pg_temp.paid(x.id);
          v_amt := case when random() < 0.6 then x.approved - v_paid else pg_temp.rint(1, x.approved - v_paid) end;
          dd := d - pg_temp.rint(0, 2); v_key := 'sim-p-' || i;
          perform public.record_expense_payment(x.id, dd, v_amt, v_key);
          if v_paid + v_amt < x.approved then insert into ops values ('partial_payment'); end if;
          if random() < 0.15 then -- 二重送信
            perform public.record_expense_payment(x.id, dd, v_amt, v_key);
            insert into ops values ('resend');
          end if;
          if random() < 0.15 then -- 承認額を超える振込は拒否される
            begin
              perform public.record_expense_payment(x.id, dd, x.approved - v_paid - v_amt + 1, v_key || '-over');
              insert into errs values (i, v_op, '承認額を超える振込が通った');
            exception when others then insert into ops values ('over_rejected');
            end;
          end if;
          select t.id into strict v_txn from public.accounting_transactions t join public.expense_payments p on p.id = t.expense_payment_id
            where p.idempotency_key = v_key and t.source = 'expense_payment';
          perform pg_temp.add_txn(v_txn, v_txn, 'expense_payment', 'expense', v_amt, dd, x.used_on, x.type, x.id, null, null);
          perform pg_temp.refresh_req(x.id);
        end if;

      elsif v_op = 'collection' then
        perform pg_temp.login_id(t1, 'aal2');
        v_users := array(select id from people order by random() limit pg_temp.rint(3, 12));
        dd := greatest(v_start, d - pg_temp.rint(0, 30)); v_amt := case when random() < 0.7 then 500 else pg_temp.rint(100, 3000) end;
        v_cat := pg_temp.pick_cat('collection_purpose'); v_key := 'sim-c-' || i;
        v_id := public.create_collection(v_cat, dd, v_amt, '架空の送金先', null, v_users, v_key);
        if random() < 0.15 then
          if public.create_collection(v_cat, dd, v_amt, '架空の送金先', null, v_users, v_key) <> v_id then insert into errs values (i, v_op, '二重送信で依頼が2つできた'); end if;
          insert into ops values ('resend');
        end if;
        insert into cols values (v_id, v_cat, dd, v_amt);
        insert into colm select m.id, v_id, m.user_id, 'unpaid', (select coalesce(max(ord), 0) from colm) + row_number() over (order by m.user_id)
          from public.collection_members m where m.collection_request_id = v_id;

      elsif v_op = 'collection_member' then
        select * into x from colm order by ord offset pg_temp.rint(0, greatest((select count(*)::int from colm) - 1, 0)) limit 1;
        if x.id is not null then
          select * into c from cols where id = x.collection;
          if x.status = 'unpaid' and random() < 0.6 then
            perform pg_temp.login_id(x.user_id);
            perform public.report_collection_payment(x.id, d, 'app', null);
            update colm set status = 'reported' where id = x.id;
          elsif x.status = 'reported' and random() < 0.3 then
            perform pg_temp.login_id(t1, 'aal2');
            perform public.return_collection_payment(x.id, '架空の差し戻し');
            update colm set status = 'unpaid' where id = x.id;
            insert into ops values ('collection_returned');
          else
            perform pg_temp.login_id(t1, 'aal2');
            perform public.confirm_collection_payment(x.id);
            if random() < 0.15 or x.status = 'confirmed' then perform public.confirm_collection_payment(x.id); insert into ops values ('resend'); end if;
            if x.status <> 'confirmed' then
              select t.id into strict v_txn from public.accounting_transactions t where t.collection_member_id = x.id and t.source = 'collection'
                order by t.generation desc limit 1;
              perform pg_temp.add_txn(v_txn, v_txn, 'collection', 'income', c.amount, d, c.activity_date, c.purpose, null, c.id, x.id);
              update colm set status = 'confirmed' where id = x.id;
            end if;
          end if;
        end if;

      elsif v_op in ('reverse', 'correct') then
        perform pg_temp.login_id(t1, 'aal2');
        select * into x from ent where not closed order by ord offset pg_temp.rint(0, greatest((select count(*)::int from ent where not closed) - 1, 0)) limit 1;
        if x.txn_id is not null then
          if v_op = 'reverse' then
            perform public.reverse_transaction(x.txn_id, '架空の取消');
            update ent set closed = true where txn_id = x.txn_id;
            insert into model values (x.entity, x.kind, x.direction, -x.amount, x.txn_date, x.activity_date, x.category, x.request, x.collection);
            if x.cmember is not null then update colm set status = 'unpaid' where id = x.cmember; end if;
          else
            if x.request is not null then
              v_cap := (select approved from reqs where id = x.request) - (pg_temp.paid(x.request) - x.amount);
              v_amt := pg_temp.rint(1, v_cap);
            else
              v_amt := pg_temp.rint(1, 200000);
            end if;
            if v_amt = x.amount then v_amt := case when x.amount > 1 then x.amount - 1 else null end; end if;
            if v_amt is not null then
              perform public.correct_transaction(x.txn_id, v_amt, '架空の訂正');
              update ent set closed = true where txn_id = x.txn_id;
              select id into strict v_txn from public.accounting_transactions where idempotency_key = 'correction:' || x.txn_id;
              insert into model values (x.entity, x.kind, x.direction, -x.amount, x.txn_date, x.activity_date, x.category, x.request, x.collection);
              perform pg_temp.add_txn(v_txn, x.entity, x.kind, x.direction, v_amt, x.txn_date, x.activity_date, x.category, x.request, x.collection, x.cmember);
            end if;
          end if;
          insert into ops values (v_op || ':' || x.kind);
          if x.request is not null then perform pg_temp.refresh_req(x.request); end if;
        end if;

      elsif v_op = 'change_amount' then
        perform pg_temp.login_id(t1, 'aal2');
        select * into x from reqs where status in ('approved', 'paid') and not deleted
          order by ord offset pg_temp.rint(0, greatest((select count(*)::int from reqs where status in ('approved', 'paid') and not deleted) - 1, 0)) limit 1;
        if x.id is not null then
          v_amt := pg_temp.rint(greatest(pg_temp.paid(x.id), 1), x.requested);
          if v_amt <> x.approved then
            perform public.change_approved_amount(x.id, v_amt, '架空の変更');
            update reqs set approved = v_amt where id = x.id;
            perform pg_temp.refresh_req(x.id);
            insert into ops values ('change_amount');
          end if;
        end if;

      else -- 承認したが振り込んでいない申請の、差し戻しと取消（削除）
        perform pg_temp.login_id(t1, 'aal2');
        select * into x from reqs where status = 'approved' and not deleted and pg_temp.paid(id) = 0 order by ord limit 1 offset pg_temp.rint(0, 3);
        if x.id is not null then
          if random() < 0.5 then
            perform public.delete_expense(x.id, '架空の取消');
            update reqs set deleted = true, status = 'returned', approved = null where id = x.id;
          else
            perform public.return_expense(x.id, '架空の差し戻し');
            update reqs set status = 'returned', approved = null where id = x.id;
          end if;
          insert into ops values ('cancel_approved');
        end if;
      end if;
    exception when others then
      insert into errs values (i, v_op, sqlerrm);
    end;
  end loop;
  perform pg_temp.logout();
end $$;
select set_config('test.today', '2027-03-31', true);
-- 入金確認 → 取消 → 確認し直し → 訂正 → 訂正の取消 → 確認し直し（同じ会員の徴収で、台帳の世代が3つになる）
do $$
declare x record; c record; v_txn uuid; v_corr uuid; k integer;
begin
  perform pg_temp.login('t1', 'aal2');
  select * into strict x from colm where status = 'unpaid' order by ord limit 1;
  select * into strict c from cols where id = x.collection;
  for k in 1..3 loop
    perform public.confirm_collection_payment(x.id);
    select id into strict v_txn from public.accounting_transactions where collection_member_id = x.id and source = 'collection' and generation = k;
    perform pg_temp.add_txn(v_txn, v_txn, 'collection', 'income', c.amount, '2027-03-31', c.activity_date, c.purpose, null, c.id, x.id);
    if k = 1 then
      perform public.reverse_transaction(v_txn, '架空の取消');
      insert into model values (v_txn, 'collection', 'income', -c.amount, '2027-03-31', c.activity_date, c.purpose, null, c.id);
    elsif k = 2 then
      perform public.correct_transaction(v_txn, c.amount + 100, '架空の訂正');
      select id into strict v_corr from public.accounting_transactions where idempotency_key = 'correction:' || v_txn;
      insert into model values (v_txn, 'collection', 'income', -c.amount, '2027-03-31', c.activity_date, c.purpose, null, c.id);
      perform pg_temp.add_txn(v_corr, v_txn, 'collection', 'income', c.amount + 100, '2027-03-31', c.activity_date, c.purpose, null, c.id, x.id);
      perform public.reverse_transaction(v_corr, '架空の取消');
      insert into model values (v_txn, 'collection', 'income', -(c.amount + 100), '2027-03-31', c.activity_date, c.purpose, null, c.id);
    end if;
    update ent set closed = true where cmember = x.id and k < 3;
  end loop;
  update colm set status = 'confirmed' where id = x.id;
  insert into ctx values ('reconfirmed', x.id);
  perform pg_temp.logout();
end $$;
select is((select status::text || '/' || count(t.id) || '/' || sum(t.signed_amount) from public.collection_members m join public.accounting_transactions t on t.collection_member_id = m.id
           where m.id = (select v from ctx where k = 'reconfirmed') group by m.status),
          'confirmed/7/' || (select amount from cols where id = (select collection from colm where id = (select v from ctx where k = 'reconfirmed'))),
          '取消・訂正のあとに確認し直しても、入金は1人分だけ（台帳の行は7行）');

select is(array(select step || ' ' || op || ': ' || msg from errs order by step), '{}'::text[], '作った操作はすべて想定どおりに成功した（承認額を超える振込は拒否された）');
-- 確かめたい場面が、乱数でちゃんと作られていること
select is(array(select k from unnest(array['resend', 'reduced', 'expense_returned', 'partial_payment', 'over_rejected', 'collection_returned', 'change_amount', 'cancel_approved',
                                           'reverse:income', 'reverse:manual_expense', 'reverse:expense_payment', 'reverse:collection',
                                           'correct:income', 'correct:manual_expense', 'correct:expense_payment', 'correct:collection']) k
                where not exists (select 1 from ops where op = k)), '{}'::text[], '前提：二重送信・減額・差し戻し・分割振込・取消・訂正（種類ごと）がすべて含まれている');
select ok((select count(*) from public.accounting_transactions) > 300, '前提：台帳に300件以上の取引がある');

-- 台帳そのもの ---------------------------------------------------------------------
select is((select sum(signed_amount) filter (where direction = 'income') || '/' || sum(signed_amount) filter (where direction = 'expense') from public.accounting_transactions),
          (select sum(amount) filter (where direction = 'income') || '/' || sum(amount) filter (where direction = 'expense') from model),
          '台帳の収入・支出の合計が期待値と一致（取消・訂正・二重送信を含めても二重計上しない）');
select is((select count(*)::int from public.accounting_transactions c join public.accounting_transactions o on o.id = c.reverses_id
           where c.txn_date <> o.txn_date or c.activity_date <> o.activity_date), 0, '取消・訂正はすべて元の取引の日付（元の月）で記録されている');
select is(array(select collection_member_id::text from public.accounting_transactions t
                where t.collection_member_id is not null and t.source <> 'reversal' and not exists (select 1 from public.accounting_transactions r where r.reverses_id = t.id)
                group by 1 having count(*) > 1), '{}'::text[], '1人の徴収で、取り消していない入金は1件だけ');
select is((select count(*)::int from public.accounting_transactions o where o.source not in ('reversal')
           and (select count(*) from public.accounting_transactions c where c.reverses_id = o.id and c.source = 'reversal') > 1), 0, '同じ取引は2回取り消されていない');

-- 経費：状態と振込額 ------------------------------------------------------------------
select is(array(select r.id::text || ' ' || r.status || ' ' || coalesce(r.approved_amount, 0) || ' ' || private.expense_paid_total(r.id) from public.expense_requests r join reqs m on m.id = r.id
                where r.status::text <> m.status or r.approved_amount is distinct from m.approved or (r.deleted_at is not null) <> m.deleted
                   or private.expense_paid_total(r.id) <> pg_temp.paid(r.id) order by 1), '{}'::text[], '経費の状態・承認額・振込済み額が期待値と一致');
select is(array(select id::text from public.expense_requests where status in ('approved', 'paid') and private.expense_paid_total(id) > approved_amount), '{}'::text[],
  '振込額の合計が承認額を超えた申請はない');
select is(array(select id::text from public.expense_requests where (status = 'paid') <> (status in ('approved', 'paid') and private.expense_paid_total(id) >= approved_amount)), '{}'::text[],
  '振込済みになるのは、振込額の合計が承認額に達したときだけ');
select ok((select count(*) from reqs where status = 'approved' and pg_temp.paid(id) > 0) > 0, '前提：一部だけ振り込んだ申請がある');
select pg_temp.login('m1');
select is(array(select p.request_id::text from public.expense_paid_totals(array(select id from reqs)) p where p.paid <> pg_temp.paid(p.request_id)), '{}'::text[],
  '申請者に返す振込済み額（expense_paid_totals）が期待値と一致');
select is((select count(*)::int from public.expense_paid_totals(array(select id from reqs))), (select count(*)::int from reqs where applicant = pg_temp.uid('m1')),
  '申請者には自分の申請の振込済み額だけを返す（ほかの会員の申請の ID を渡しても返さない）');

-- 集計 ---------------------------------------------------------------------------
-- 期待値：model と、経費（活動ベースは承認額を利用日で数える）
create function pg_temp.expect(f date, t date, b text) returns table (d date, direction public.txn_direction, amount integer, kind text, category uuid, entity uuid) language sql as $$
  select case b when 'cash' then txn_date else activity_date end, direction, amount, kind, category, entity from model
  where case b when 'cash' then txn_date else activity_date end between f and t and (b = 'cash' or kind <> 'expense_payment')
  union all
  select used_on, 'expense', approved, 'expense_payment', type, null from reqs
  where b = 'activity' and status in ('approved', 'paid') and not deleted and used_on between f and t
$$;
create function pg_temp.cash_through(t date) returns bigint language sql as $$
  select 1000000 + coalesce(sum(case direction when 'income' then amount else -amount end), 0) from model where txn_date <= t
$$;

-- 期間：全体、年度ごと、月ごと、乱数で選んだ任意期間
create temp table ranges (f date, t date, label text);
insert into ranges values ('2024-04-01', '2027-03-31', '全期間');
insert into ranges select make_date(y, 4, 1), make_date(y + 1, 3, 31), y || '年度' from generate_series(2024, 2026) y;
insert into ranges select m, (m + interval '1 month - 1 day')::date, to_char(m, 'YYYY-MM') from generate_series('2024-04-01'::date, '2027-03-01', '1 month') m;
insert into ranges select ('2024-04-01'::date + make_interval(months => a))::date, ('2024-04-01'::date + make_interval(months => a + b + 1) - interval '1 day')::date, '任意'
from (select floor(random() * 36)::int a, floor(random() * 12)::int b from generate_series(1, 30)) s where a + b < 36;
grant all on ranges to public;
-- 月の途中の日を渡しても、月初から月末までに広げる
insert into ranges values ('2025-02-01', '2025-02-28', '月の途中の日を指定');

create temp table rep (f date, t date, label text, basis text, j jsonb);
grant all on rep to public;
select pg_temp.login('t1', 'aal2');
insert into rep select f, t, label, b, report_summary(case when label = '月の途中の日を指定' then '2025-02-15'::date else f end, case when label = '月の途中の日を指定' then '2025-02-27'::date else t end, b)
from ranges, unnest(array['cash', 'activity']) b;
select pg_temp.logout();

create function pg_temp.n(j jsonb, k text) returns bigint language sql immutable as $$ select (j ->> k)::bigint $$;
select is(array(select label || ' ' || basis || ' ' || f from rep where (j ->> 'from')::date <> f or (j ->> 'to')::date <> t), '{}'::text[], '期間は月初から月末までに広げられる');
select is(array(select label || ' ' || basis || ' ' || f || ' ' || pg_temp.n(j, 'income_total') from rep
                where pg_temp.n(j, 'income_total') <> (select coalesce(sum(amount), 0) from pg_temp.expect(f, t, basis) where direction = 'income')),
  '{}'::text[], '収入合計が期待値と一致（全期間・年度・月・任意期間、現金・活動ベース）');
select is(array(select label || ' ' || basis || ' ' || f || ' ' || pg_temp.n(j, 'expense_total') from rep
                where pg_temp.n(j, 'expense_total') <> (select coalesce(sum(amount), 0) from pg_temp.expect(f, t, basis) where direction = 'expense')),
  '{}'::text[], '支出合計が期待値と一致（現金ベースは振込額、活動ベースは承認額）');
select is(array(select label || ' ' || basis || ' ' || f from rep where pg_temp.n(j, 'net') <> pg_temp.n(j, 'income_total') - pg_temp.n(j, 'expense_total')),
  '{}'::text[], '収入合計 − 支出合計 ＝ 純額');
select is(array(select label || ' ' || f from rep where basis = 'cash' and pg_temp.n(j, 'opening_balance') + pg_temp.n(j, 'net') <> pg_temp.n(j, 'closing_balance')),
  '{}'::text[], '期首残高 ＋ 純額 ＝ 期末残高');
select is(array(select label || ' ' || basis || ' ' || f from rep
                where pg_temp.n(j, 'opening_balance') <> pg_temp.cash_through(f - 1) or pg_temp.n(j, 'closing_balance') <> pg_temp.cash_through(t)),
  '{}'::text[], '期首・期末残高が期待値と一致（基準にかかわらず現金の残高）');
select is(array(select label || ' ' || basis || ' ' || f from rep
                where (select sum((m ->> 'income')::bigint) from jsonb_array_elements(j -> 'months') m) <> pg_temp.n(j, 'income_total')
                   or (select sum((m ->> 'expense')::bigint) from jsonb_array_elements(j -> 'months') m) <> pg_temp.n(j, 'expense_total')),
  '{}'::text[], '月ごとの合計 ＝ 期間の合計');
select is(array(select label || ' ' || f || ' ' || (m ->> 'month') from rep, jsonb_array_elements(j -> 'months') with ordinality mm(m, k)
                where basis = 'cash' and (m ->> 'balance')::bigint <> pg_temp.n(j, 'opening_balance')
                  + (select sum((x ->> 'income')::bigint - (x ->> 'expense')::bigint) from jsonb_array_elements(j -> 'months') with ordinality xx(x, l) where l <= k)),
  '{}'::text[], '月ごとの残高 ＝ 期首残高 ＋ その月までの収支（最後の月の残高は期末残高）');
select is(array(select label || ' ' || basis || ' ' || f from rep
                where pg_temp.n(j, 'collection_income') + pg_temp.n(j, 'other_income') <> pg_temp.n(j, 'income_total')
                   or pg_temp.n(j, 'request_expense') + pg_temp.n(j, 'manual_expense') <> pg_temp.n(j, 'expense_total')
                   or (select coalesce(sum((x ->> 'amount')::bigint), 0) from jsonb_array_elements(j -> 'income_by_category') x) <> pg_temp.n(j, 'income_total')
                   or (select coalesce(sum((x ->> 'amount')::bigint), 0) from jsonb_array_elements(j -> 'expense_by_category') x) <> pg_temp.n(j, 'expense_total')),
  '{}'::text[], '区分ごとの合計 ＝ 全体（徴収＋その他＝収入、経費＋手動＝支出、区分の内訳の合計）');
create function pg_temp.expect_cats(f date, t date, b text, dir public.txn_direction) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'amount', amount) order by amount desc, name), '[]') from (
    select case e.kind when 'collection' then '徴収（' || c.name || '）' when 'manual_expense' then '手動：' || c.name else c.name end as name, sum(e.amount) as amount
    from pg_temp.expect(f, t, b) e join public.categories c on c.id = e.category where e.direction = dir group by 1 having sum(e.amount) <> 0) s
$$;
select is(array(select label || ' ' || basis || ' ' || f from rep
                where j -> 'income_by_category' <> pg_temp.expect_cats(f, t, basis, 'income') or j -> 'expense_by_category' <> pg_temp.expect_cats(f, t, basis, 'expense')),
  '{}'::text[], '区分ごとの金額が期待値と一致');
select is(array(select label || ' ' || basis || ' ' || f from rep
                where pg_temp.n(j, 'collection_income') <> (select coalesce(sum(amount), 0) from pg_temp.expect(f, t, basis) where kind = 'collection')
                   or pg_temp.n(j, 'request_expense') <> (select coalesce(sum(amount), 0) from pg_temp.expect(f, t, basis) where kind = 'expense_payment')),
  '{}'::text[], '徴収の収入と経費の支出が期待値と一致');
select is(array(select label || ' ' || basis || ' ' || f from rep
                where pg_temp.n(j, 'income_count') <> (select count(*) from (select entity from pg_temp.expect(f, t, basis) where direction = 'income' group by entity having sum(amount) > 0) s)),
  '{}'::text[], '収入の件数は、取り消していない取引の数（訂正しても1件）');
-- 経費申請の件数・金額（基準にかかわらず利用日で数える）
select is(array(select label || ' ' || basis || ' ' || f from rep, lateral (
                  select count(*) as cnt, coalesce(sum(requested), 0) as req, coalesce(sum(approved), 0) as appr, coalesce(sum(pg_temp.paid(id)), 0) as paid,
                         coalesce(sum(approved - pg_temp.paid(id)) filter (where status = 'approved'), 0) as pending
                  from reqs where used_on between f and t and not deleted) m
                where pg_temp.n(j, 'request_count') <> m.cnt or pg_temp.n(j, 'requested_total') <> m.req or pg_temp.n(j, 'approved_total') <> m.appr
                   or pg_temp.n(j, 'request_paid_total') <> m.paid or pg_temp.n(j, 'pending_payment_total') <> m.pending),
  '{}'::text[], '経費申請の件数・申請額・承認額・振込済み額・未払い残額が期待値と一致');
-- 承認額と振込額を混同しない
select ok((select pg_temp.n(j, 'request_expense') from rep where label = '全期間' and basis = 'cash') = (select sum(pg_temp.paid(id)) from reqs)
      and (select pg_temp.n(j, 'request_expense') from rep where label = '全期間' and basis = 'activity') = (select sum(approved) from reqs where status in ('approved', 'paid') and not deleted)
      and (select sum(pg_temp.paid(id)) from reqs) <> (select sum(approved) from reqs where status in ('approved', 'paid') and not deleted),
  '承認額と振込額を混同しない（現金ベースの経費の支出は振込額、活動ベースは承認額で、この2つは違う額）');
-- 任意期間 ＝ その中の月の合計、続く月の期首 ＝ 前の月の期末
select is(array(select r.label || ' ' || r.basis || ' ' || r.f || ' ' || k from rep r, unnest(array['income_total', 'expense_total', 'net', 'income_count', 'request_count', 'requested_total']) k
                where r.label not in ('月の途中の日を指定') and pg_temp.n(r.j, k) <> (select sum(pg_temp.n(m.j, k)) from rep m where m.basis = r.basis and m.label ~ '^\d{4}-\d{2}$' and m.f between r.f and r.t)),
  '{}'::text[], '任意期間・年度・全期間の数字 ＝ その中の月の合計');
select is(array(select a.label from rep a join rep b on b.basis = a.basis and b.f = a.t + 1 and b.label ~ '^\d{4}-\d{2}$'
                where a.label ~ '^\d{4}-\d{2}$' and pg_temp.n(a.j, 'closing_balance') <> pg_temp.n(b.j, 'opening_balance')),
  '{}'::text[], '翌月の期首残高 ＝ 前の月の期末残高');

-- 年次グラフ
create temp table yearly (basis text, y jsonb);
grant all on yearly to public;
select pg_temp.login('t1', 'aal2');
insert into yearly select b, y from unnest(array['cash', 'activity']) b, jsonb_array_elements(report_yearly(2026, 3, b)) y;
select pg_temp.logout();
select is(array(select yl.basis || ' ' || (y ->> 'year') from yearly yl join rep on rep.basis = yl.basis and rep.label = (y ->> 'year') || '年度'
                where (y ->> 'income')::bigint <> pg_temp.n(j, 'income_total') or (y ->> 'expense')::bigint <> pg_temp.n(j, 'expense_total')),
  '{}'::text[], '年次グラフの数字 ＝ 年度の会計報告の数字');
select is((select count(*)::int from yearly), 6, '年次グラフは3年度分');

-- 報告の詳細（区分別・会員別・徴収依頼別）
create temp table det (label text, f date, t date, basis text, j jsonb, s jsonb);
grant all on det to public;
select pg_temp.login('t1', 'aal2');
insert into det select label, f, t, basis, report_details(f, t, basis), j from rep where label <> '月の途中の日を指定';
select pg_temp.logout();
create function pg_temp.dsum(j jsonb, arr text, k text) returns bigint language sql immutable as $$ select coalesce(sum((x ->> k)::bigint), 0) from jsonb_array_elements(j -> arr) x $$;
select is(array(select label || ' ' || basis || ' ' || f from det
                where pg_temp.dsum(j, 'by_type', 'paid') <> pg_temp.dsum(j, 'by_member', 'paid')
                   or pg_temp.dsum(j, 'by_type', 'requested') <> pg_temp.dsum(j, 'by_member', 'requested')
                   or pg_temp.dsum(j, 'by_type', 'count') <> pg_temp.dsum(j, 'by_member', 'count')),
  '{}'::text[], '詳細：区分別の合計 ＝ 会員別の合計');
select is(array(select label || ' ' || f from det where basis = 'cash'
                and (pg_temp.dsum(j, 'by_type', 'paid') <> pg_temp.n(s, 'request_expense') or pg_temp.dsum(j, 'collections', 'amount') <> pg_temp.n(s, 'collection_income'))),
  '{}'::text[], '詳細（現金ベース）：振込額の合計 ＝ 経費の支出、徴収依頼別の合計 ＝ 徴収の収入');
select is(array(select label || ' ' || f from det where basis = 'activity'
                and (pg_temp.dsum(j, 'by_type', 'approved') <> pg_temp.n(s, 'request_expense') or pg_temp.dsum(j, 'by_type', 'requested') <> pg_temp.n(s, 'requested_total')
                     or pg_temp.dsum(j, 'by_type', 'count') <> pg_temp.n(s, 'request_count') or pg_temp.dsum(j, 'collections', 'amount') <> pg_temp.n(s, 'collection_income'))),
  '{}'::text[], '詳細（活動ベース）：承認額の合計 ＝ 経費の支出、申請額・件数 ＝ 概要、徴収依頼別の合計 ＝ 徴収の収入');

-- 概要・徴収の画面の数字（collection_stats）
create temp table cstats (id uuid, purpose text, activity_date date, amount_per_person integer, planned_total bigint, confirmed_total bigint, unpaid_count bigint, reported_count bigint, confirmed_count bigint, created_at timestamptz);
grant all on cstats to public;
select pg_temp.login('t1', 'aal2');
insert into cstats select * from collection_stats();
select pg_temp.logout();
select is(array(select s.id::text from cstats s join cols c on c.id = s.id
                where s.confirmed_total <> (select coalesce(sum(amount), 0) from model where collection = s.id)
                   or s.planned_total <> c.amount * (select count(*) from colm where collection = s.id)
                   or s.unpaid_count <> (select count(*) from colm where collection = s.id and status = 'unpaid')
                   or s.reported_count <> (select count(*) from colm where collection = s.id and status = 'reported')
                   or s.confirmed_count <> (select count(*) from colm where collection = s.id and status = 'confirmed')),
  '{}'::text[], '徴収依頼ごとの確認済み総額・予定額・人数が期待値と一致');
select is((select count(*)::int from cstats), (select count(*)::int from cols), '徴収依頼はすべて一覧に出る');
select is((select sum(confirmed_total)::bigint from cstats), (select pg_temp.n(j, 'collection_income') from rep where label = '全期間' and basis = 'cash'),
  '徴収依頼ごとの確認済み総額の合計 ＝ 会計報告の徴収の収入');
-- 概要の「現在の残高」は今年度の期末残高（年度をまたいでも、期首残高を登録した年度から数える）
select is((select pg_temp.n(j, 'closing_balance') from rep where label = '2026年度' and basis = 'cash'), pg_temp.cash_through('2027-03-31'),
  '概要の現在の残高 ＝ 最初の期首残高 ＋ それからのすべての現金収支');

select * from finish();
rollback;
