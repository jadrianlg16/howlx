"use client";
import { api } from "howl/trpc/react";
import { useEffect, useState } from "react";
import Spinner from "../../spinner";
import ConsultantCard from "./ConsultantCard";

type Consultant = {
  id: number;
  firstname: string;
  lastname: string;
  email: string;
  rating: number;
  user_id: string | null;
};

type ConsultantFeedbackGroup = {
  consultant: Consultant;
  seen: Set<string>;
  comments: Array<{
    client: { firstname: string; lastname: string } | null;
    feedback: string;
    timestamp: string;
  }>;
};

export default function FormsResults() {
  const [selectedConsultantId, setSelectedConsultantId] = useState<
    number | undefined
  >(undefined);
  const [consultantPages, setConsultantPages] = useState<
    Record<number, number>
  >({});

  const { data: consultantList, isLoading: loadingConsultants } =
    api.consultant.getAll.useQuery();
  const {
    data: results,
    isLoading,
    error,
  } = api.feedback.getAll.useQuery(
    selectedConsultantId ? { consultantId: selectedConsultantId } : {},
  );

  useEffect(() => {
    setConsultantPages({});
  }, [results]);

  if (isLoading || loadingConsultants) return <Spinner />;
  if (error)
    return (
      <div className="text-center text-red-500">Error: {error.message}</div>
    );

  const groupedByConsultant = results?.reduce(
    (acc: Record<number, ConsultantFeedbackGroup>, feedback) => {
      const consultant = feedback.consultant;
      const id = consultant?.id;
      if (!consultant || id == null) return acc;
      const key = `${feedback.consultant_feedback}-${feedback.timestamp}`;

      if (!acc[id]) {
        acc[id] = {
          consultant: {
            ...consultant,
            rating: consultant.rating ?? 0, // ensure number
          },
          seen: new Set<string>(),
          comments: [],
        };
      }

      if (!acc[id].seen.has(key)) {
        acc[id].comments.push({
          client: feedback.client ?? null,
          feedback: feedback.consultant_feedback ?? "",
          timestamp:
            feedback.timestamp instanceof Date
              ? feedback.timestamp.toISOString()
              : String(feedback.timestamp),
        });
        acc[id].seen.add(key);
      }

      return acc;
    },
    {},
  );

  return (
    <div className="my-10 w-full px-4 sm:px-8">
      <h2 className="mb-6 text-center text-2xl font-semibold text-gray-800">
        Comentarios de encuestas
      </h2>

      <div className="mb-8 flex justify-center">
        <select
          className="rounded border px-3 py-1"
          onChange={(e) =>
            setSelectedConsultantId(
              e.target.value === "" ? undefined : parseInt(e.target.value),
            )
          }
          value={selectedConsultantId ?? ""}
        >
          <option value="">Todos</option>
          {consultantList?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.firstname} {c.lastname}
            </option>
          ))}
        </select>
      </div>

      {/*
        client_feedback has no ingest path in this deployment — the only writer
        was a Google Sheets importer behind an unauthenticated endpoint, now
        deleted. With nothing to render this component previously showed a
        heading, a dropdown and permanent blank space, re-querying every ten
        seconds. Say so instead.
      */}
      {(!groupedByConsultant ||
        Object.keys(groupedByConsultant).length === 0) && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-8 text-center">
          <p className="mb-1 font-medium text-gray-700">
            Todavía no hay comentarios de encuestas
          </p>
          <p className="text-sm text-gray-500">
            Esta vista lee la tabla <code>client_feedback</code>, que se llena
            desde una encuesta post-llamada. No hay ninguna integración de
            encuestas configurada en esta instalación.
          </p>
        </div>
      )}

      <div className="space-y-6">
        {groupedByConsultant &&
          Object.values(groupedByConsultant).map(({ consultant, comments }) => (
            <ConsultantCard
              key={consultant.id}
              consultant={consultant}
              comments={comments}
              currentPage={consultantPages[consultant.id] ?? 1}
              onPageChange={(newPage) =>
                setConsultantPages((pages) => ({
                  ...pages,
                  [consultant.id]: newPage,
                }))
              }
            />
          ))}
      </div>
    </div>
  );
}
