import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/shell/page";
import { Library } from "@/components/library/library";
import type { ProductDTO } from "@/components/library/form";
import { getDb } from "@/server/db/client";
import { listProducts } from "@/server/library/products";

export const metadata: Metadata = { title: "Product library" };
export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  const items = await listProducts(await getDb());
  return (
    <Page index={7} section="Settings · Product library" meta="What you sell, who it fits, how you answer" title="Library">
      <Link href="/settings" className="micro -mt-4 self-start hover:text-ink">
        ← Settings
      </Link>
      <Library initial={JSON.parse(JSON.stringify(items)) as ProductDTO[]} />
    </Page>
  );
}
