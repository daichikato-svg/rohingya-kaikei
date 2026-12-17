import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ロヒンギャプロジェクト会計局",
    short_name: "会計局",
    description: "ロヒンギャプロジェクトの会計管理アプリ",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f6f8",
    theme_color: "#1b2f5b",
    lang: "ja",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
