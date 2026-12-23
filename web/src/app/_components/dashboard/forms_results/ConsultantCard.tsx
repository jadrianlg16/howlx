import CommentItem from "./CommentItem";

interface ConsultantCardProps {
  consultant: {
    id: number;
    firstname: string;
    lastname: string;
    email: string;
    /** null when nobody has rated them yet. */
    rating: number | null;
  };
  comments: {
    client: { firstname: string; lastname: string } | null;
    feedback: string;
    timestamp: string;
  }[];
  currentPage: number;
  onPageChange: (newPage: number) => void;
}

const COMMENTS_PER_PAGE = 3;

export default function ConsultantCard({
  consultant,
  comments,
  currentPage,
  onPageChange,
}: ConsultantCardProps) {
  const totalPages = Math.ceil(comments.length / COMMENTS_PER_PAGE);
  const start = (currentPage - 1) * COMMENTS_PER_PAGE;
  const visibleComments = comments.slice(start, start + COMMENTS_PER_PAGE);

  return (
    <div className="rounded-lg border bg-white p-6 shadow-md">
      <div className="mb-4">
        <h3 className="text-xl font-semibold text-gray-800">
          {consultant.firstname} {consultant.lastname}
        </h3>
        <p className="text-sm text-gray-600">{consultant.email}</p>
        <p className="mt-1 text-sm text-gray-700">
          ⭐{" "}
          {consultant.rating === null
            ? "Sin calificación"
            : `${consultant.rating} / 5.0`}
        </p>
      </div>

      <div className="mt-4 space-y-3">
        {visibleComments.map((comment, i) => (
          <CommentItem key={i} comment={comment} />
        ))}
      </div>

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <button
            className="rounded border bg-gray-100 px-3 py-1 text-sm hover:bg-gray-200"
            onClick={() => onPageChange(Math.max(currentPage - 1, 1))}
            disabled={currentPage === 1}
          >
            Anterior
          </button>
          <span className="text-sm text-gray-600">
            Página {currentPage} de {totalPages}
          </span>
          <button
            className="rounded border bg-gray-100 px-3 py-1 text-sm hover:bg-gray-200"
            onClick={() => onPageChange(Math.min(currentPage + 1, totalPages))}
            disabled={currentPage === totalPages}
          >
            Siguiente
          </button>
        </div>
      )}
    </div>
  );
}
