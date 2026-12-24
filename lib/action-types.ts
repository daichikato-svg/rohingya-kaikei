export type ActionResult =
  | { ok: true; message?: string; redirectTo?: string; id?: string }
  | { ok: false; error: string; fields?: Record<string, string>; needMfa?: boolean; loginUrl?: string };
export type Action = (form: FormData) => Promise<ActionResult>;
