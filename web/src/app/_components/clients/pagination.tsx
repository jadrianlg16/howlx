"use client";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  length: number;
  firstIndex: number;
  lastIndex: number;
  paginate: (pageNumber: number) => void;
}

const Pagination = ({
  currentPage,
  totalPages,
  length,
  firstIndex,
  lastIndex,
  paginate,
}: PaginationProps) => {
  return (
    <div className="pt-3">
      {length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 md:flex-nowrap md:gap-0">
          <div className="text-sm text-gray-600">
            Mostrando {firstIndex + 1} - {Math.min(lastIndex, length)} de{" "}
            {length} registros
          </div>
          <div className="flex flex-wrap gap-1 md:flex-nowrap">
            <button
              onClick={() => paginate(1)}
              disabled={currentPage === 1}
              className={`rounded border px-3 py-1 ${currentPage === 1 ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
            >
              «
            </button>
            <button
              onClick={() => paginate(currentPage - 1)}
              disabled={currentPage === 1}
              className={`rounded border px-3 py-1 ${currentPage === 1 ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
            >
              ‹
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1).map(
              (number) => (
                <button
                  key={number}
                  onClick={() => paginate(number)}
                  className={`rounded border px-3 py-1 ${currentPage === number ? "bg-purple-500 text-white" : "hover:bg-gray-100"}`}
                >
                  {number}
                </button>
              ),
            )}

            <button
              onClick={() => paginate(currentPage + 1)}
              disabled={currentPage === totalPages}
              className={`rounded border px-3 py-1 ${currentPage === totalPages ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
            >
              ›
            </button>
            <button
              onClick={() => paginate(totalPages)}
              disabled={currentPage === totalPages}
              className={`rounded border px-3 py-1 ${currentPage === totalPages ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
            >
              »
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Pagination;
