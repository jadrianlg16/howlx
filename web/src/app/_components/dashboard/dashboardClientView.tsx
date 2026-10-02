// src/app/_components/dashboard/dashboardClientView.tsx
"use client";

import { useEffect, useState } from "react";
import FormsResults from "@/app/_components/dashboard/forms_results/formsResults";
import CallAnalyticsPanel from "@/app/_components/dashboard/callAnalyticsPanel";
import ToggleButton from "@/app/_components/toggleButton";
import {
  getUserRole,
  type UserRoleData,
} from "@/app/utils/services/userService";

export default function DashboardClientView() {
  const [selectedView, setSelectedView] = useState<number>(1);
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);

  useEffect(() => {
    async function fetchRole() {
      const roleData = await getUserRole();
      setUserRole(roleData);
    }
    fetchRole();
  }, []);

  const isAdmin = userRole?.role === "administrator";

  return (
    <div className="container mx-auto p-4">
      {isAdmin && (
        <>
          <div
            className="mx-auto mb-6 flex items-center justify-end gap-2 rounded-md bg-gray-100 p-1"
            style={{ width: 500 }}
          >
            <ToggleButton
              id={1}
              selected={selectedView === 1}
              setSelected={setSelectedView}
              large
              label="Análisis"
            />
            <ToggleButton
              id={2}
              selected={selectedView === 2}
              setSelected={setSelectedView}
              large
              label="Comentarios"
            />
          </div>
          <div style={{ height: 12 }} />
        </>
      )}

      {selectedView === 1 ? (
        <CallAnalyticsPanel />
      ) : (
        isAdmin && <FormsResults />
      )}
    </div>
  );
}
