// // app/settings/page.tsx (or pages/settings.tsx for Pages Router)
// 'use client';

// import { useState } from 'react';
// import AIProviderSettings from '../../_components/settings/AIProviderSettings';

// export default function ai() {

//   return (
//     <div className="container mx-auto p-6">
//       <h1 className="text-3xl font-bold mb-8 text-center">System Settings</h1>
//       {<AIProviderSettings />}
//     </div>
//   );
// }

// app/settings/page.tsx (or pages/settings.tsx for Pages Router)
"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getUserRole } from "@/app/utils/services/userService";
import type { UserRoleData } from "@/app/utils/services/userService";
import AIProviderSettings from "../../_components/settings/AIProviderSettings";
import ScoringRubric from "../../_components/settings/ScoringRubric";
import Spinner from "@/app/_components/spinner";

export default function AI() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const checkUserRole = async () => {
      try {
        setLoading(true);

        // Obtener el rol del usuario usando el servicio
        const roleData = await getUserRole();

        setUserRole(roleData);

        // Verificar si el usuario es administrador
        if (roleData.role !== "administrator") {
          // Redirigir o mostrar mensaje de acceso denegado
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

  // Mostrar spinner mientras carga
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  // Mostrar error si algo salió mal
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

  // Mostrar la página de configuración AI
  return (
    <div className="container mx-auto px-4 py-8">
      {/* Indicador de rol (opcional) */}
      {/* <div className="bg-blue-50 p-3 rounded-md mb-4">
        <span className="font-semibold">Rol actual:</span> Administrador
        <span className="ml-2 text-gray-500">
          (Tienes acceso completo para gestionar configuraciones de AI)
        </span>
      </div> */}

      {/* Contenido principal */}
      <div className="mb-6">
        <h1 className="mb-8 text-center text-3xl font-bold">System Settings</h1>
        <AIProviderSettings />
        <ScoringRubric />
      </div>

      {/* Botón de navegación adicional si lo necesitas */}
      <div className="mt-8 flex justify-center">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            router.push("/main");
          }}
          className="mr-4 rounded bg-gray-500 px-6 py-2 text-white transition-colors hover:bg-gray-600"
        >
          Volver al inicio
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            router.back();
          }}
          className="hover:bg-primary-dark rounded bg-primary px-6 py-2 text-white transition-colors"
        >
          Atrás
        </button>
      </div>
    </div>
  );
}
