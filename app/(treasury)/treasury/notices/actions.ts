"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";
import { checkbox, id, optionalId, requiredText } from "@/lib/validation/fields";

const schema = z.object({ id: optionalId, title: requiredText(100, "タイトルを入力してください"), body: requiredText(5000, "本文を入力してください"), important: checkbox });

export const saveNotice = defineAction("treasurer", schema, async (v) => {
  await rpc("save_notice", { p_id: v.id, p_title: v.title, p_body: v.body, p_importance: v.important ? "important" : "normal" });
  return { message: v.id ? "お知らせを更新しました" : "お知らせを投稿しました", redirectTo: "/treasury/notices" };
});
export const deleteNotice = defineAction("treasurer", z.object({ id }), async (v) => {
  await rpc("delete_notice", { p_id: v.id });
  return { message: "お知らせを削除しました", redirectTo: "/treasury/notices" };
});
