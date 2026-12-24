/** 画面にそのまま出してよい文のエラー（ブラウザ側で使う）。通信の失敗などの英語の文は出さない */
export class ShownError extends Error {}

export const NETWORK_ERROR = "通信に失敗しました。電波の良い場所でもう一度お試しください";

/** 画面に出す文。ShownError 以外（fetch の "Failed to fetch" など）は fallback にする */
export function shownMessage(e: unknown, fallback = NETWORK_ERROR) {
  return e instanceof ShownError ? e.message : fallback;
}
