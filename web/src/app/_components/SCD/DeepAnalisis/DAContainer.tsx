"use client";
import { useEffect, useState } from "react";
import SlidingChatPanel from "./slidingChatPannel";
import RagResponsePanel from "./ragResponsePannel";
import { Sparkles } from "lucide-react";
import type { CallLogEntry } from "@/app/utils/types/callLogTypes";
import type { UserRoleData } from "@/app/utils/services/userService";
import { getUserRole } from "@/app/utils/services/userService";
import {
  getCallLogs,
  getSupervisedConsultants,
} from "@/app/utils/services/callLogsService";
import { LoadingAnimation } from "@/app/_components/loadingAnimation";

interface Source {
  call_id: string;
  text: string;
  score: number;
}

interface ResponseData {
  answer: string;
  sources: Source[];
}

// Transform CallLogEntry to the format expected by SlidingChatPanel
interface CallOption {
  id: string;
  name: string;
  callDate: string;
  client: string;
  clientCompany: string;
  category: string;
  rating: string;
}

const DAContainer = () => {
  const [callIds, setCallIds] = useState<string[]>([]);
  const [question, setQuestion] = useState("");
  const [responseData, setResponseData] = useState<ResponseData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // User and call logs state
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>([]);
  const [userRole, setUserRole] = useState<UserRoleData | null>(null);
  const [loadingCalls, setLoadingCalls] = useState<boolean>(true);
  const [callsError, setCallsError] = useState<string | null>(null);
  const [, setSupervisedConsultants] = useState<number[]>([]);

  // Available calls for the chat panel (latest 5 by default)
  const [availableCalls, setAvailableCalls] = useState<CallOption[]>([]);

  // Get user role
  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        setLoadingCalls(true);

        const data = await getUserRole();
        setUserRole(data);

        if (data.role === "supervisor") {
          const consultants = await getSupervisedConsultants();
          setSupervisedConsultants(consultants);
        }
      } catch (err) {
        console.error("Error obteniendo rol de usuario:", err);
        setCallsError(
          err instanceof Error
            ? err.message
            : "Error obteniendo rol de usuario",
        );
        setLoadingCalls(false);
      }
    };

    void fetchUserRole();
  }, []);

  // Get call logs
  useEffect(() => {
    const fetchCallLogs = async () => {
      try {
        if (!userRole) return;

        setLoadingCalls(true);

        const data = await getCallLogs();
        setCallLogs(data);

        // Transform to CallOption format and get latest 5
        const transformedCalls: CallOption[] = data
          .sort(
            (a, b) =>
              new Date(b.callDate).getTime() - new Date(a.callDate).getTime(),
          ) // Sort by newest first
          .slice(0, 5) // Get latest 5
          .map((log) => ({
            id: log.id.toString(),
            name:
              log.tittle ||
              `Call with ${log.client || `${log.clientFirstName} ${log.clientLastName}`.trim()}`,
            callDate: log.callDate,
            client:
              log.client ||
              `${log.clientFirstName} ${log.clientLastName}`.trim(),
            clientCompany: log.clientCompany,
            category: log.category,
            rating: log.rating,
          }));

        setAvailableCalls(transformedCalls);
      } catch (err) {
        console.error("Error obteniendo logs de llamadas:", err);
        setCallsError(
          err instanceof Error
            ? err.message
            : "Error obteniendo logs de llamadas",
        );
      } finally {
        setLoadingCalls(false);
      }
    };

    if (userRole) {
      void fetchCallLogs();
    }
  }, [userRole]);

  // Load saved data from localStorage on component mount
  useEffect(() => {
    const savedCallIds = localStorage.getItem("ragChatCallIds");
    const savedResponse = localStorage.getItem("ragChatResponse");
    const savedQuestion = localStorage.getItem("ragChatQuestion");

    if (savedCallIds) {
      setCallIds(JSON.parse(savedCallIds));
    }

    if (savedResponse) {
      setResponseData(JSON.parse(savedResponse));
    }

    if (savedQuestion) {
      setQuestion(savedQuestion);
    }
  }, []);

  // Update localStorage when data changes
  useEffect(() => {
    localStorage.setItem("ragChatCallIds", JSON.stringify(callIds));
  }, [callIds]);

  useEffect(() => {
    if (responseData) {
      localStorage.setItem("ragChatResponse", JSON.stringify(responseData));
    }
  }, [responseData]);

  useEffect(() => {
    localStorage.setItem("ragChatQuestion", question);
  }, [question]);

  // Handle search functionality - search through all call logs
  const handleSearchCalls = (searchTerm: string): CallOption[] => {
    if (!searchTerm.trim()) {
      // Return latest 5 calls when no search term
      return callLogs
        .sort(
          (a, b) =>
            new Date(b.callDate).getTime() - new Date(a.callDate).getTime(),
        )
        .slice(0, 5)
        .map((log) => ({
          id: log.id.toString(),
          name:
            log.tittle ||
            `Call with ${log.client || `${log.clientFirstName} ${log.clientLastName}`.trim()}`,
          callDate: log.callDate,
          client:
            log.client || `${log.clientFirstName} ${log.clientLastName}`.trim(),
          clientCompany: log.clientCompany,
          category: log.category,
          rating: log.rating,
        }));
    }

    const filtered = callLogs.filter((log) => {
      const searchLower = searchTerm.toLowerCase();
      return (
        (log.tittle && log.tittle.toLowerCase().includes(searchLower)) ||
        (log.client && log.client.toLowerCase().includes(searchLower)) ||
        (log.clientFirstName &&
          log.clientFirstName.toLowerCase().includes(searchLower)) ||
        (log.clientLastName &&
          log.clientLastName.toLowerCase().includes(searchLower)) ||
        (log.clientCompany &&
          log.clientCompany.toLowerCase().includes(searchLower)) ||
        (log.category && log.category.toLowerCase().includes(searchLower)) ||
        (log.rating && log.rating.toLowerCase().includes(searchLower)) ||
        (log.summary && log.summary.toLowerCase().includes(searchLower)) ||
        (log.feedback && log.feedback.toLowerCase().includes(searchLower))
      );
    });

    return filtered
      .sort(
        (a, b) =>
          new Date(b.callDate).getTime() - new Date(a.callDate).getTime(),
      )
      .map((log) => ({
        id: log.id.toString(),
        name:
          log.tittle ||
          `Call with ${log.client || `${log.clientFirstName} ${log.clientLastName}`.trim()}`,
        callDate: log.callDate,
        client:
          log.client || `${log.clientFirstName} ${log.clientLastName}`.trim(),
        clientCompany: log.clientCompany,
        category: log.category,
        rating: log.rating,
      }));
  };

  const handleAddCallId = (callId: string) => {
    if (callId && !callIds.includes(callId)) {
      setCallIds([...callIds, callId]);
    }
  };

  const handleRemoveCallId = (callId: string) => {
    setCallIds(callIds.filter((id) => id !== callId));
  };

  const handleSubmitQuestion = async () => {
    if (!question) {
      setError("Please enter a question.");
      return;
    }

    if (callIds.length === 0) {
      setError("Please add at least one call ID.");
      return;
    }

    setIsLoading(true);
    setError(null);

    const requestData = {
      question: question,
      call_ids: callIds,
    };

    try {
      // Started in the background and polled, rather than held open on one
      // synchronous POST. Embedding a long call on CPU takes tens of seconds,
      // and a request that sits there is indistinguishable from a hung page —
      // it can also outlive an intermediate proxy timeout. The start/status
      // pair existed for exactly this and had no caller until now.
      const start = await fetch("/api/rag/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestData),
      });

      if (!start.ok) {
        throw new Error(`Server responded with status: ${start.status}`);
      }

      const { request_id: requestId } = (await start.json()) as {
        request_id: string;
      };

      // ~2 minutes at 2s. Long enough for a handful of long calls on CPU,
      // short enough that a wedged job surfaces as an error rather than
      // spinning forever.
      const POLL_INTERVAL_MS = 2000;
      const MAX_ATTEMPTS = 60;

      let data: ResponseData | null = null;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

        const poll = await fetch(`/api/rag/status/${requestId}`);
        if (!poll.ok) {
          throw new Error(`Server responded with status: ${poll.status}`);
        }

        const status = (await poll.json()) as {
          status: "pending" | "processing" | "completed" | "failed";
          result?: ResponseData;
          error?: string;
        };

        if (status.status === "completed") {
          data = status.result ?? null;
          break;
        }
        if (status.status === "failed") {
          throw new Error(status.error ?? "The analysis failed");
        }
      }

      if (!data) {
        throw new Error("The analysis timed out. Try again with fewer calls.");
      }

      setResponseData(data);
    } catch (error) {
      setError(
        `Error: ${error instanceof Error ? error.message : "Unknown error occurred"}`,
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Loading states similar to CallLogsTable
  if (loadingCalls && !userRole) {
    return (
      <div className="flex min-h-[500px] flex-col items-center justify-center p-12">
        <div className="mb-6">
          <LoadingAnimation alt="Cargando rol de usuario" />
        </div>
        <h3 className="mb-3 text-xl font-semibold text-gray-900">
          Cargando perfil de usuario...
        </h3>
        <p className="mb-4 text-gray-500">
          Obteniendo tu nivel de acceso y permisos.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-[#B351FF]">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>Un momento por favor</span>
        </div>
      </div>
    );
  }

  if (loadingCalls) {
    return (
      <div className="flex min-h-[500px] flex-col items-center justify-center p-12">
        <div className="mb-6">
          <LoadingAnimation alt="Cargando registros de llamadas" />
        </div>
        <h3 className="mb-3 text-xl font-semibold text-gray-900">
          Cargando registros de llamadas...
        </h3>
        <p className="mb-4 text-gray-500">
          Obteniendo datos de todas las interacciones.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm text-[#B351FF]">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>Preparando el AI Q&A</span>
        </div>
      </div>
    );
  }

  if (callsError) {
    return (
      <div className="w-full p-20 text-center text-red-500">
        Error: {callsError}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-purple-50/30">
      <div className="mx-auto max-w-7xl p-6">
        {/* Header */}
        <div className="mb-8 text-center">
          <div className="mb-4 flex items-center justify-center gap-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#B351FF] to-[#9d44e8] p-3 shadow-lg">
              <Sparkles className="h-8 w-8 text-white" />
            </div>
            <h1 className="bg-gradient-to-r from-[#B351FF] to-[#9d44e8] bg-clip-text text-3xl font-bold text-transparent">
              AI Q&A
            </h1>
          </div>
          <p className="mx-auto max-w-2xl text-lg text-gray-600">
            Ask intelligent questions about your call recordings and get instant
            cited insights with a RAG powered AI
          </p>
        </div>

        {/* User Role Indicator */}
        {userRole && (
          <div className="mx-auto mb-6 max-w-7xl rounded-md bg-blue-50 p-3">
            <span className="font-semibold">Rol actual:</span>{" "}
            {userRole.role === "administrator"
              ? "Administrador"
              : userRole.role === "supervisor"
                ? "Supervisor"
                : "Consultor"}
            {userRole.role !== "administrator" && (
              <span className="ml-2 text-gray-500">
                (Mostrando tus llamadas según tu nivel de acceso)
              </span>
            )}
          </div>
        )}

        {/* Main Content */}
        <div className="flex h-[calc(100vh-250px)] min-h-[700px] flex-col gap-6 lg:flex-row">
          <SlidingChatPanel
            question={question}
            callIds={callIds}
            onQuestionChange={setQuestion}
            onAddCallId={handleAddCallId}
            onRemoveCallId={handleRemoveCallId}
            onSubmitQuestion={handleSubmitQuestion}
            availableCalls={availableCalls}
            onSearchCalls={handleSearchCalls}
          />

          <RagResponsePanel
            responseData={responseData}
            isLoading={isLoading}
            error={error}
          />
        </div>
      </div>
    </div>
  );
};

export default DAContainer;
