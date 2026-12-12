const test = require("node:test");
const assert = require("node:assert/strict");
const InterviewReportModel = require("../src/models/interviewReport.model");
const BlacklistTokenModel = require("../src/models/blacklist.model");

test("InterviewReport schema defines { user: 1, createdAt: -1 } index", () => {
  const indexes = InterviewReportModel.schema.indexes();
  const hasCompoundIndex = indexes.some(
    ([fields]) => fields.user === 1 && fields.createdAt === -1
  );
  assert.equal(hasCompoundIndex, true);
});

test("BlacklistToken schema defines token index and 24h TTL index on createdAt", () => {
  const indexes = BlacklistTokenModel.schema.indexes();
  const hasTokenIndex = indexes.some(([fields]) => fields.token === 1);
  const hasTtlIndex = indexes.some(
    ([fields, options]) =>
      fields.createdAt === 1 && options?.expireAfterSeconds === 60 * 60 * 24
  );
  assert.equal(hasTokenIndex, true);
  assert.equal(hasTtlIndex, true);
});
