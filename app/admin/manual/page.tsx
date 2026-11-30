import { requireAdminOperator } from "@/lib/admin/operator-guard";
import { ManualViewer } from "@/components/admin/manual-viewer";
import { MANUAL_SECTIONS, MANUAL_VERSION } from "@/lib/admin/manual-content";

/** 運営マニュアル（運営スタッフ・責任者のみ閲覧）。静的な内容で、DBは参照・変更しない。権限は requireAdminOperator（責任者＋有効なスタッフ）。 */
export default async function ManualPage() {
  await requireAdminOperator("/admin/manual");
  return <ManualViewer sections={MANUAL_SECTIONS} version={MANUAL_VERSION} />;
}
