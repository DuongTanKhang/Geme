import test from "node:test";
import assert from "node:assert/strict";
import { agentInsightsError } from "./chatgpt-agent-insights-error.js";

test("distinguishes an invalid endpoint from a missing published agent", () => {
  assert.match(agentInsightsError(404, "Invalid URL (GET /v1/ad_account/agent_insights)"), /chưa phục vụ đường dẫn/);
  assert.match(agentInsightsError(404, "No published agent"), /chưa tìm thấy trợ lý/);
});
test("distinguishes authentication, permission and temporary failures", () => {
  assert.match(agentInsightsError(401, ""), /khóa kết nối/i);
  assert.match(agentInsightsError(403, ""), /quyền đọc/);
  assert.match(agentInsightsError(429, ""), /giới hạn/);
  assert.match(agentInsightsError(503, ""), /tạm thời/);
});
