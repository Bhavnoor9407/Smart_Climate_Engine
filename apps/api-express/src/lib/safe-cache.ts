export interface CacheClient {
  get(key: string): Promise<string | null>;
  setex(key: string, ttlSeconds: number, value: string): Promise<unknown>;
}

export interface CacheLogger {
  warn(obj: object, msg: string): void;
}

export const DEFAULT_CACHE_TIMEOUT_MS = 250;

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Cache operation timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function getCached(
  client: CacheClient,
  key: string,
  logger: CacheLogger,
  timeoutMs: number = DEFAULT_CACHE_TIMEOUT_MS,
): Promise<string | null> {
  try {
    return await withTimeout(client.get(key), timeoutMs);
  } catch (err) {
    logger.warn({ err, cacheKey: key }, "Cache read failed, falling back to database");
    return null;
  }
}

export async function setCached(
  client: CacheClient,
  key: string,
  ttlSeconds: number,
  value: string,
  logger: CacheLogger,
  timeoutMs: number = DEFAULT_CACHE_TIMEOUT_MS,
): Promise<void> {
  try {
    await withTimeout(client.setex(key, ttlSeconds, value), timeoutMs);
  } catch (err) {
    logger.warn({ err, cacheKey: key }, "Cache write failed, continuing without caching");
  }
}