import type { Metadata } from "next";
import AdminPage from "@/components/admin/AdminPage";
import ReportsAdmin from "@/components/admin/ReportsAdmin";

export const metadata: Metadata = { title: "신고 관리 · 스푼마크", robots: { index: false } };

export default function Page() {
  return (
    <AdminPage title="신고 관리" path="/admin/reports">
      <ReportsAdmin />
    </AdminPage>
  );
}
