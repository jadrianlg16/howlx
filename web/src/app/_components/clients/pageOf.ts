/**
 * One page of *rows*, with the numbers the pagination bar prints.
 *
 * *rows* are the filtered ones, so the bar offers only pages that exist. The
 * requested page is clamped to them: deleting the last row of the last page
 * would otherwise leave an empty table under "Mostrando 9 - 8".
 */
export function pageOf<T>(rows: T[], requestedPage: number, size: number) {
  const totalPages = Math.ceil(rows.length / size);
  const currentPage = Math.max(1, Math.min(requestedPage, totalPages));
  const firstIndex = (currentPage - 1) * size;
  const lastIndex = firstIndex + size;

  return {
    rows: rows.slice(firstIndex, lastIndex),
    currentPage,
    totalPages,
    firstIndex,
    lastIndex,
  };
}
