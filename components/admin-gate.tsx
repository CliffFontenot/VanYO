"use client";

import { AdminDesk, type AdminDeskRow } from "@/components/admin-desk";
import { OperatorUnlock } from "@/components/operator-unlock";

export function AdminGate({ today, rows }: { today: string; rows: AdminDeskRow[] }) {
  return (
    <OperatorUnlock>
      <AdminDesk today={today} rows={rows} />
    </OperatorUnlock>
  );
}
