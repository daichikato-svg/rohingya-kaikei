-- 会計報告の速さ（docs/performance.md）。テーブルの構造と関数の動作（返す値）は変えない。
--
-- private.balance_through は、会計報告1回で月の数だけ（年度なら12回、5年なら60回）呼ばれる。balance_before も報告のたびに呼ばれる。
-- PL/pgSQL は同じ問い合わせを6回目から「汎用の計画」で実行する。汎用の計画では
-- 「v_base.fiscal_year is null or txn_date >= public.fiscal_year_start(v_base.fiscal_year)」が定数にならず、
-- 日付の索引を使えないうえに、台帳の行ごとに fiscal_year_start を呼ぶ。
-- 5年分の架空データ（台帳 約1.6万行）で、年度の会計報告が約1秒、5年の報告が約3秒かかっていた。
-- 毎回その引数で計画を立てる（custom plan）ようにすると、年度の報告は約0.1秒になる。
alter function private.balance_through(date) set plan_cache_mode = force_custom_plan;
alter function private.balance_before(date) set plan_cache_mode = force_custom_plan;
