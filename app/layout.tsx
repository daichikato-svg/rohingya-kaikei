import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toaster";
import { isProduction } from "@/lib/env";
import "./globals.css";
import styles from "./layout.module.css";

export const metadata: Metadata = {
  title: { default: "ロヒンギャプロジェクト会計局", template: "%s｜会計局" },
  description: "ロヒンギャプロジェクトの会計管理アプリ",
  applicationName: "会計局",
  appleWebApp: { capable: true, title: "会計局", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
  robots: { index: false, follow: false },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#1b2f5b" };
// CSP の nonce と会員ごとの表示のため、すべてリクエストごとに描画する
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body className={styles.body}>
        {!isProduction() && <div className={styles.devBanner}>開発環境（テスト用のデータです）</div>}
        {children}
        <Toaster />
      </body>
    </html>
  );
}
