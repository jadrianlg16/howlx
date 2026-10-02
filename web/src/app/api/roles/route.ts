import { auth } from "@/server/auth";
import { NextResponse } from "next/server";
import { getUserRoleFromDb } from "./utils";

// Asegúrate de que esta función esté exportada como GET
export async function GET(_request: Request) {
  try {
    // Obtener la sesión del usuario autenticado
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Usuario no autenticado o ID no disponible" },
        { status: 401 },
      );
    }

    const userId = session.user.id;

    // Usar la función de utilidad para obtener el rol
    const userData = await getUserRoleFromDb(userId);

    if (!userData) {
      return NextResponse.json(
        { error: "No se pudo determinar el rol del usuario" },
        { status: 404 },
      );
    }

    return NextResponse.json(userData);
  } catch (error) {
    console.error("Error detallado al obtener rol de usuario:", error);
    return NextResponse.json(
      {
        error: "Internal Server Error",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
