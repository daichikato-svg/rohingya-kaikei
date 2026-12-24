export const PAGE_SIZE = 30;
export const parsePage = (v: string | undefined) => Math.min(Math.max(1, Math.trunc(Number(v)) || 1), 10_000);
/** 次のページがあるか分かるように、1件多く読む */
export const pageRange = (page: number): [number, number] => [(page - 1) * PAGE_SIZE, page * PAGE_SIZE];
export const isUuid = (v: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
/** 1件多く読んだ結果から、このページに出す行と、次のページがあるかを返す */
export const pageRows = <T>(all: T[]): { rows: T[]; hasNext: boolean } => ({ rows: all.slice(0, PAGE_SIZE), hasNext: all.length > PAGE_SIZE });
