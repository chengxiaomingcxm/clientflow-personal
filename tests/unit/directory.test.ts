// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { Workbook } from "exceljs";
import { expect, it } from "vitest";
import { classify, mockCandidate, score, type Company } from "@/lib/directory/model";
import { exportBook, parseBook } from "@/lib/directory/workbook";

const key = "OTI-000142";
const company: Company = {
  key,
  line: 2,
  version: 0,
  fields: { 客户编号: key, 公司名称: "Test Inc", 跟进状态: "跟进中", 备注: "=1+1" },
  raw: {
    Name: "Test Inc",
    Phone: "(555) 010-0000",
    City: "Sample",
    State: "PA",
    "Street 1": "1 West Street",
    "FF DBA Name 1": "Fixture LLC",
    NVOCC: "NVOCC",
    FF: "FF",
  },
  logs: [{ 客户编号: key, 沟通摘要: "人工记录" }],
};
it("matches DBA and normalized evidence once, flagging phone and location conflicts", () => {
  const candidate = {
    ...mockCandidate(company),
    name: "Fixture",
    phone: "+1 5550100000",
    street: "1 West St.",
  };
  expect(score(company, candidate).total).toBe(100);
  expect(score(company, { ...candidate, city: "Elsewhere", phone: "999" }).conflicts).toEqual([
    "电话",
    "城市及州",
  ]);
});
it("flags CRM matches, missing identifiers and changes to a registered name", () => {
  expect(
    classify(
      [company],
      [],
      [{ id: "a", company: "Test", name: "Test", phone: null, notes: null }],
    )[0].action,
  ).toBe("冲突");
  expect(classify([{ ...company, key: "" }], [], [])[0].action).toBe("冲突");
  expect(
    classify(
      [company],
      [{ revision: 1, data: { ...company, fields: { 公司名称: "Other" } } }],
      [],
    )[0].action,
  ).toBe("冲突");
});
it("reads second-row headers and writes untrusted text as text", async () => {
  const book = new Workbook();
  const raw = book.addWorksheet("OTI List");
  raw.addRow(["List as of: 2026-12-22"]);
  raw.addRow(["Name", "Organization Number", "Nation", "City", "FF", "NVOCC", "Phone", "Fax"]);
  raw.addRow(["Test", "000142", "UNITED STATES", "Sample", "FF", "NVOCC", "001", "002"]);
  const parsed = await parseBook(await book.xlsx.writeBuffer());
  expect(parsed.companies[0]).toMatchObject({ key, fields: { 电话: "001" }, raw: { Fax: "002" } });
  const out = new Workbook();
  await out.xlsx.load(await exportBook([company], []));
  expect(out.getWorksheet("企业名录")!.getCell("V2").value).toBe("=1+1");
});
it("runs isolated migrations, prevents stale updates, protects simulation and safely undoes", async () => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync("tests/db/bootstrap.sql", "utf8"));
    for (const file of readdirSync("supabase/migrations")
      .filter((f) => f.endsWith(".sql"))
      .sort())
      await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
    const uid = crypto.randomUUID();
    await db.exec(
      `insert into auth.users(id,email) values ('${uid}','fixture@example.com');set role authenticated; set request.jwt.claim.sub='${uid}'`,
    );
    async function api(op: string, p: object = {}) {
      const result = await db.query<{ value: unknown }>(
        "select public.directory_request($1) as value",
        [JSON.stringify({ ...p, op })],
      );
      return result.rows[0].value;
    }
    await api("import", { rows: [company] });
    await expect(api("import", { rows: [company] })).rejects.toThrow("刷新");
    expect(await api("list")).toMatchObject({ total: 1 });
    for (const simulated of [true, false]) {
      const batch = crypto.randomUUID();
      await api("create", { batch, members: [key], simulated });
      async function worker(op: string, args: object = {}) {
        const result = await db.query<{ value: { lease: string } }>(
          "select public.oti_step($1,$2,$3) as value",
          [uid, batch, JSON.stringify({ op, key, ...args })],
        );
        return result.rows[0].value;
      }
      await expect(worker("status")).rejects.toThrow();
      await db.exec("reset role; set role service_role");
      if (simulated) await expect(worker("start")).rejects.toThrow();
      else {
        expect(await worker("preview", { tokens: ["search:test"] })).toBe(0);
        await worker("start", { ceiling: 3 });
        const { lease } = await worker("claim");
        expect(await worker("claim")).toBeNull();
        const params = { lease, kind: "search", token: "search:test" };
        await worker("pause");
        expect(await worker("reserve", params)).toBeNull();
        await worker("resume");
        for (let i = 0; i < 3; i++)
          expect(await worker("reserve", params)).toEqual({ cached: null });
        expect(await worker("reserve", params)).toEqual({ blocked: true });
        await worker("cache", { ...params, result: ["https://example.com"] });
        expect(await worker("reserve", params)).toEqual({ cached: ["https://example.com"] });
        expect(await worker("finish", { lease, task: { state: "failed" } })).toMatchObject({
          requests: 3,
          hits: 1,
        });
        await worker("cancel");
        expect(await worker("claim")).toBeNull();
      }
      await db.exec("reset role; set role authenticated");
      const review = {
        candidate: { url: "https://example.com", evidence: "https://example.com/about" },
        decision: "已确认官网",
      };
      const approve = { batch, key, review, previous: null };
      await api("review", approve);
      await expect(api("review", approve)).rejects.toThrow("记录已变化");
      expect(await api("list")).toMatchObject({ total: simulated ? 1 : 0 });
      const missing = { ...review, decision: "已确认官网，无公开邮箱" };
      await expect(
        api("review", {
          batch,
          key,
          previous: review,
          review: { ...missing, email: "invented@example.org" },
        }),
      ).rejects.toThrow("邮箱须留空");
      await api("review", { batch, key, previous: review, review: missing });
      expect(await api("items", { batch })).toMatchObject([{ review: missing }]);
      expect(await api("list", { status: missing.decision })).toMatchObject({
        total: simulated ? 0 : 1,
      });
      await api("review", {
        batch,
        key,
        previous: missing,
        review: {
          ...review,
          decision: "已确认邮箱",
          email: "test@example.com",
          source: "https://example.com/contact",
        },
      });
      expect(await api("undo", { batch })).toEqual([]);
      expect(await api("list")).toMatchObject({
        total: 1,
        rows: [{ data: { fields: company.fields, logs: company.logs } }],
      });
    }
    await db.exec(`set request.jwt.claim.sub='${crypto.randomUUID()}'`);
    expect(await api("list")).toMatchObject({ total: 0 });
    await expect(
      api("create", { batch: crypto.randomUUID(), members: [key], simulated: false }),
    ).rejects.toThrow();
  } finally {
    await db.close();
  }
});
