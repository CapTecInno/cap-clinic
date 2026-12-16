interface PageResult<T> {
  data: T[] | null;
  count: number | null;
  error: { message: string } | null;
}

export async function fetchAll<T>(
  getPage: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<T[]> {
  const items: T[] = [];
  const pageSize = 500;
  while (true) {
    const result = await getPage(items.length, items.length + pageSize - 1);
    if (result.error) throw new Error(result.error.message);
    if (!result.data || result.count === null) throw new Error("Unable to determine the total number of records.");
    items.push(...result.data);
    if (items.length >= result.count) return items;
    if (result.data.length === 0) throw new Error("Could not retrieve all records.");
  }
}
