import type { Metadata } from "next";
import AdminPage from "@/components/admin/AdminPage";
import NotificationsAdmin from "@/components/admin/NotificationsAdmin";

export const metadata: Metadata = { title: "알림 발송 · 스푼마크", robots: { index: false } };

export default function Page() {
  return (
    <AdminPage title="알림 발송" path="/admin/notifications">
      <NotificationsAdmin />
    </AdminPage>
  );
}
