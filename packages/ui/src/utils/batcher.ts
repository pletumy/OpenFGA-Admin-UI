/**
 * Collects `load(key)` calls made within `windowMs` into a single `fetchMany` call
 * (DataLoader pattern). Keys missing from the result resolve to `null`.
 */
export function createBatcher<T>(
  fetchMany: (keys: string[]) => Promise<Map<string, T>>,
  windowMs = 10,
  maxBatch = 200
) {
  let pending = new Map<
    string,
    { resolve: (v: T | null) => void; reject: (e: unknown) => void }[]
  >();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    timer = undefined;
    const batch = pending;
    pending = new Map();
    const keys = [...batch.keys()];
    for (let i = 0; i < keys.length; i += maxBatch) {
      const slice = keys.slice(i, i + maxBatch);
      try {
        const found = await fetchMany(slice);
        for (const key of slice) {
          for (const waiter of batch.get(key) ?? []) waiter.resolve(found.get(key) ?? null);
        }
      } catch (error) {
        for (const key of slice) for (const waiter of batch.get(key) ?? []) waiter.reject(error);
      }
    }
  };

  return {
    load(key: string): Promise<T | null> {
      return new Promise((resolve, reject) => {
        pending.set(key, [...(pending.get(key) ?? []), { resolve, reject }]);
        if (!timer) timer = setTimeout(flush, windowMs);
      });
    },
  };
}
