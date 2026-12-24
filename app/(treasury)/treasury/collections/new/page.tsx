import type { Metadata } from "next";
import { Page } from "@/components/ui/layout";
import { requireTreasurer } from "@/lib/auth";
import { CollectionForm } from "../collection-form";

export const metadata: Metadata = { title: "徴収依頼を作成する" };

export default async function NewCollectionPage() {
  await requireTreasurer();
  return <Page title="徴収依頼を作成する" back={{ href: "/treasury/collections", label: "500円徴収" }} narrow><CollectionForm /></Page>;
}
