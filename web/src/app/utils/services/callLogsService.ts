import axios from "axios";
import type { CallLogEntry } from "../types/callLogTypes";

export const getCallLogs = async (): Promise<CallLogEntry[]> => {
  try {
    const response = await axios.get<CallLogEntry[]>("/api/callLogs");
    return response.data;
  } catch (error) {
    console.error("Error obteniendo logs de llamadas:", error);
    if (axios.isAxiosError(error) && error.response) {
      throw new Error(error.response.data.error || "Failed to fetch call logs");
    }
    throw new Error("Error obteniendo logs de llamadas");
  }
};

/** The consultants the signed-in supervisor or administrator supervises. */
export const getSupervisedConsultants = async (): Promise<number[]> => {
  try {
    const response = await axios.get<{ consultants: number[] }>(
      "/api/supervision",
    );
    return response.data.consultants || [];
  } catch (error) {
    console.error("Error obteniendo consultores supervisados:", error);
    if (axios.isAxiosError(error) && error.response) {
      throw new Error(
        error.response.data.error || "Failed to fetch supervised consultants",
      );
    }
    throw new Error("Error obteniendo consultores supervisados");
  }
};
