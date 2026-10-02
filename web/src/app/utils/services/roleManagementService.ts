import axios from "axios";
import type {
  UserTableData,
  UserUpdateData,
} from "../types/roleManagementType";

/**
 * Every user, with their access level.
 */
export const getAllUsers = async (): Promise<UserTableData[]> => {
  try {
    const response = await axios.get<UserTableData[]>(
      "/api/roleManagement/users",
    );
    return response.data;
  } catch (error) {
    console.error("Error al obtener usuarios:", error);
    if (axios.isAxiosError(error) && error.response) {
      throw new Error(error.response.data.error || "Error al obtener usuarios");
    }
    throw new Error("Error al obtener usuarios");
  }
};

/**
 * The consultants one supervisor supervises.
 */
export const getSupervisedUsers = async (
  supervisorId: number,
): Promise<number[]> => {
  try {
    const response = await axios.get<{ supervisedUsers: number[] }>(
      `/api/roleManagement/supervision?supervisorId=${supervisorId}`,
    );
    return response.data.supervisedUsers;
  } catch (error) {
    console.error("Error al obtener usuarios supervisados:", error);
    if (axios.isAxiosError(error) && error.response) {
      throw new Error(
        error.response.data.error || "Error al obtener usuarios supervisados",
      );
    }
    throw new Error("Error al obtener usuarios supervisados");
  }
};

/**
 * Change a user's access level.
 */
export const updateUserAccess = async (
  updateData: UserUpdateData,
): Promise<UserTableData> => {
  try {
    const response = await axios.put<UserTableData>(
      "/api/roleManagement/access",
      updateData,
    );
    return response.data;
  } catch (error) {
    console.error("Error al actualizar acceso de usuario:", error);
    if (axios.isAxiosError(error) && error.response) {
      throw new Error(
        error.response.data.error || "Error al actualizar acceso de usuario",
      );
    }
    throw new Error("Error al actualizar acceso de usuario");
  }
};
