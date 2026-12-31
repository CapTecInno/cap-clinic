export function matchesDirectorySearch(query: string, values: readonly (string | null | undefined)[], phone?: string | null): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = values.map((value) => value?.toLowerCase() || "");
  const phoneDigits = phone?.replace(/[\s()+.-]/g, "");
  return terms.every((term) => text.some((value) => value.includes(term))
    || (/^\+?[\d().-]*\d[\d().-]*$/.test(term) && Boolean(phoneDigits?.includes(term.replace(/[()+.-]/g, "")))));
}
