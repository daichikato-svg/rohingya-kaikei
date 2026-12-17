"use server";

import { z } from "zod";
import { defineAction, rpc } from "@/lib/action";

export const markAllRead = defineAction("member", z.object({}), async () => {
  await rpc("mark_notifications_read");
});
