const apps: [RegExp, string][] = [
  [/\bLine\//i, "LINE"],
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB/, "Facebook"],
  [/Twitter for|TwitterAndroid/i, "X"],
];
/** アプリ内ブラウザの名前。Google はアプリ内ブラウザでのログインを拒否するので、先に案内を出す */
export const inAppBrowser = (userAgent: string | null) => apps.find(([re]) => re.test(userAgent ?? ""))?.[1] ?? null;
