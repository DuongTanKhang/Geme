import assert from "node:assert/strict";
import test from "node:test";
import { redisConnectionOptions } from "./redis-connection.js";

test("tests without Redis never connect to the default developer queue", () => {
  const previous = { node: process.env.NODE_ENV, redis: process.env.REDIS_URL };
  try {
    process.env.NODE_ENV = "test";
    delete process.env.REDIS_URL;
    assert.equal(redisConnectionOptions().port, 1);
    process.env.REDIS_URL = "redis://127.0.0.1:56379/15";
    assert.equal(redisConnectionOptions().port, 56379);
    assert.equal(redisConnectionOptions(true).maxRetriesPerRequest, null);
  } finally {
    if (previous.node === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.node;
    if (previous.redis === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = previous.redis;
  }
});
