export const PAGE_SIZE = 30;
export const parsePage = (v: string | undefined) => Math.min(Math.max(1, Math.trunc(Number(v)) || 1), 10_000);
/** 次のページがあるか分かるように、1件多く読む */
export const pageRange = (page: number): [number, number] => [(page - 1) * PAGE_SIZE, page * PAGE_SIZE];
export const isUuid = (v: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
