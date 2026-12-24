import type { Metadata } from "next";
import AdminPage from "@/components/admin/AdminPage";
import SecurityAdmin from "@/components/admin/SecurityAdmin";

export const metadata: Metadata = { title: "운영자 보안 · 스푼마크", robots: { index: false } };

export default function Page() {
  return (
    <AdminPage title="운영자 보안" path="/admin/security">
      <SecurityAdmin />
    </AdminPage>
  );
}
