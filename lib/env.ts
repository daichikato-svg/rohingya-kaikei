// 秘密でない環境変数だけをここで読む（クライアントからも使えるのは NEXT_PUBLIC_ のものだけ）
function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`環境変数 ${name} が設定されていません（docs/setup.md を参照）`);
  return value;
}

export const supabaseUrl = () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
export const supabaseKey = () =>
  required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
/** production と明示したときだけ本番扱いにする。設定漏れのときは会員にメールを送らない側に倒す */
export const isProduction = () => process.env.APP_ENV === "production";
export const appBaseUrl = () => (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
