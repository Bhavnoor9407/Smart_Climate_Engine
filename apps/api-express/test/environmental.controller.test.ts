import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Request, Response } from "express";
import {
  createEnvironmentalHandlers,
  type DatabaseClient,
} from "../src/controllers/environmental.controller.js";
import type { CacheClient } from "../src/lib/safe-cache.js";

const rows = [{ variable: "temperature", value: 31 }];

function fakeDb() {
  const db = {
    calls: 0,
    async query() {
      db.calls += 1;
      return { rows, rowCount: rows.length };
    },
  };
  return db satisfies DatabaseClient & { calls: number };
}

function fakeLogger() {
  const warnings: string[] = [];
  return {
    warnings,
    warn(_obj: object, msg: string) {
      warnings.push(msg);
    },
  };
}

function fakeRes() {
  const res = {
    body: undefined as unknown,
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

function handlersWith(cache: CacheClient, db = fakeDb(), logger = fakeLogger()) {
  const handlers = createEnvironmentalHandlers({
    cache,
    db,
    logger,
    cacheTimeoutMs: 20,
  });
  return { ...handlers, db, logger };
}

const failingCache: CacheClient = {
  async get() {
    throw new Error("Redis unavailable");
  },
  async setex() {
    throw new Error("Redis unavailable");
  },
};

const hangingCache: CacheClient = {
  get: () => new Promise<string | null>(() => {}),
  setex: () => new Promise<unknown>(() => {}),
};

const dataReq = { query: {} } as unknown as Request;
const summaryReq = {} as unknown as Request;

describe("environmental handlers when Redis is unavailable", () => {
  test("data endpoint falls back to the database when cache get/set reject", async () => {
    const { getEnvironmentalData, db, logger } = handlersWith(failingCache);
    const res = fakeRes();

    await getEnvironmentalData(dataReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows, total: 1 });
    assert.equal(db.calls, 1);
    assert.equal(logger.warnings.length, 2);
  });

  test("summary endpoint falls back to the database when cache get/set reject", async () => {
    const { getEnvironmentalSummary, db, logger } = handlersWith(failingCache);
    const res = fakeRes();

    await getEnvironmentalSummary(summaryReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows });
    assert.equal(db.calls, 1);
    assert.equal(logger.warnings.length, 2);
  });

  test("data endpoint does not hang when Redis never responds", async () => {
    const { getEnvironmentalData } = handlersWith(hangingCache);
    const res = fakeRes();
    const started = Date.now();

    await getEnvironmentalData(dataReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows, total: 1 });
    assert.ok(Date.now() - started < 1000, "response should be bounded by the cache timeout");
  });

  test("summary endpoint does not hang when Redis never responds", async () => {
    const { getEnvironmentalSummary } = handlersWith(hangingCache);
    const res = fakeRes();
    const started = Date.now();

    await getEnvironmentalSummary(summaryReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows });
    assert.ok(Date.now() - started < 1000, "response should be bounded by the cache timeout");
  });
});

describe("environmental handlers when Redis is healthy", () => {
  test("data endpoint still serves cache hits without querying the database", async () => {
    const cache: CacheClient = {
      async get() {
        return JSON.stringify(rows);
      },
      async setex() {
        return "OK";
      },
    };
    const { getEnvironmentalData, db } = handlersWith(cache);
    const res = fakeRes();

    await getEnvironmentalData(dataReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows, source: "cache" });
    assert.equal(db.calls, 0);
  });

  test("summary endpoint still serves cache hits without querying the database", async () => {
    const cache: CacheClient = {
      async get() {
        return JSON.stringify(rows);
      },
      async setex() {
        return "OK";
      },
    };
    const { getEnvironmentalSummary, db } = handlersWith(cache);
    const res = fakeRes();

    await getEnvironmentalSummary(summaryReq, res as unknown as Response);

    assert.deepEqual(res.body, { success: true, data: rows, source: "cache" });
    assert.equal(db.calls, 0);
  });
});