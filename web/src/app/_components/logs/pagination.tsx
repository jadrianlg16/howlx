"use client";
import React from "react";

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  itemsCount: number;
  itemsPerPage: number;
  onPageChange: (pageNumber: number) => void;
}

const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  itemsCount,
  itemsPerPage,
  onPageChange,
}) => {
  // The range of rows shown
  const indexOfFirstItem = (currentPage - 1) * itemsPerPage + 1;
  const indexOfLastItem = Math.min(currentPage * itemsPerPage, itemsCount);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 md:flex-nowrap md:gap-0">
      <div className="text-sm text-gray-600">
        Mostrando {indexOfFirstItem} a {indexOfLastItem} de {itemsCount}{" "}
        registros
      </div>
      <div className="flex flex-wrap gap-1 md:flex-nowrap">
        <button
          onClick={() => onPageChange(1)}
          disabled={currentPage === 1}
          className={`rounded border px-3 py-1 ${currentPage === 1 ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
        >
          «
        </button>
        <button
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          className={`rounded border px-3 py-1 ${currentPage === 1 ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
        >
          ‹
        </button>

        {Array.from({ length: totalPages }, (_, i) => i + 1).map((number) => (
          <button
            key={number}
            onClick={() => onPageChange(number)}
            className={`rounded border px-3 py-1 ${currentPage === number ? "bg-purple-500 text-white" : "hover:bg-gray-100"}`}
          >
            {number}
          </button>
        ))}

        <button
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          className={`rounded border px-3 py-1 ${currentPage === totalPages ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
        >
          ›
        </button>
        <button
          onClick={() => onPageChange(totalPages)}
          disabled={currentPage === totalPages}
          className={`rounded border px-3 py-1 ${currentPage === totalPages ? "cursor-not-allowed bg-gray-100 text-gray-400" : "hover:bg-gray-100"}`}
        >
          »
        </button>
      </div>
    </div>
  );
};

export default Pagination;
