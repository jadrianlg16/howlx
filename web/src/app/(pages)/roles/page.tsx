"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getUserRole } from "@/app/utils/services/userService";
import type { UserRoleData } from "@/app/utils/services/userService";
import UserManagementTable from "@/app/_components/roles/roleManagementTable";
import Spinner from "@/app/_components/spinner";

const Roles = () => {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const checkUserRole = async () => {
      try {
        setLoading(true);

        // Resolve the caller's role through the roles service
        const roleData = await getUserRole();

        setUserRole(roleData);

        // Only administrators may open this page
        if (roleData.role !== "administrator") {
          // Anyone else gets the access-denied screen
          setError(
            "Acceso denegado. Solo los administradores pueden acceder a esta página.",
          );
        }
      } catch (err) {
        console.error("Error al verificar rol:", err);
        setError(
          err instanceof Error ? err.message : "Error al verificar permisos",
        );
      } finally {
        setLoading(false);
      }
    };

    void checkUserRole();
  }, []);

  // Spinner while the role loads
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  // The error, or access denied
  if (error || !userRole || userRole.role !== "administrator") {
    return (
      <div className="flex h-screen flex-col items-center justify-center bg-bg-dark">
        <h1 className="mb-4 text-2xl font-bold">Acceso Denegado</h1>
        <p className="mb-4 text-lg">
          {error || "Solo los administradores pueden acceder a esta página."}
        </p>
        <button
          onClick={() => router.push("/main")}
          className="hover:bg-primary-dark rounded bg-primary px-6 py-2 text-white transition-colors"
        >
          Volver al inicio
        </button>
      </div>
    );
  }

  // The user management page itself
  return (
    <div className="container mx-auto px-4 py-8">
      {/* Role badge */}
      <div className="mb-4 rounded-md bg-blue-50 p-3">
        <span className="font-semibold">Rol actual:</span> Administrador
        <span className="ml-2 text-gray-500">
          (Tienes acceso completo para gestionar usuarios)
        </span>
      </div>

      <UserManagementTable />
    </div>
  );
};

export default Roles;
