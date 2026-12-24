import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Directory } from "@/components/directory/directory";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps a failed save, then finishes three manual items in simplified 2-field UI without blocking on list refresh", async () => {
  const items = [1, 2, 3].map((n) => ({
    snapshot: {
      key: "OTI-" + n,
      fields: { 公司名称: "Company " + n, 国家: "UNITED STATES", 城市: "Newark" },
      raw: { Name: "Company " + n, Nation: "UNITED STATES", City: "Newark", NVOCC: "NVOCC" },
      logs: [],
      line: n + 1,
    },
    review: null as Record<string, unknown> | null,
    history: [] as unknown[],
    applied: null as number | null,
    undone: false,
  }));

  const tasks = Object.fromEntries(
    items.map(({ snapshot: { key } }) => [
      key,
      {
        state: "待复核",
        calls: 1,
        round: 1,
        queue: [],
        seen: [],
        failures: 0,
        findings: [
          {
            points: 50,
            pages: [],
            snippets: [],
            time: "2026-01-01T00:00:00.000Z",
            emailOptions:
              key === "OTI-2"
                ? []
                : [
                    {
                      email: "ops@" + key.toLowerCase() + ".example.org",
                      source: "https://example.org",
                    },
                  ],
            candidate: {
              url: "https://" + key.toLowerCase() + ".example.org",
              evidence: "https://" + key.toLowerCase() + ".example.org",
              name: key,
              phone: "",
              city: "",
              state: "",
              street: "",
              freight: true,
            },
          },
        ],
      },
    ]),
  );

  let failOnce = true;
  vi.spyOn(window, "confirm").mockReturnValue(true);

  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const { op, key, review } = body;

    // 模拟第一次保存邮箱失败后，后台目录 list 刷新挂起，验证前端不阻塞继续操作
    if (op === "list" && !failOnce) {
      return new Promise(() => {});
    }

    if (op === "review") {
      if (review.decision === "已确认邮箱" && failOnce) {
        failOnce = false;
        return Response.json({ error: "保存失败" }, { status: 409 });
      }
      const target = items.find((i) => i.snapshot.key === key)!;
      target.review = { ...review, time: new Date().toISOString() };
      target.applied = (target.applied ?? 0) + 1;
      return Response.json(items.map((i) => ({ ...i })));
    }

    const responses: Record<string, unknown> = {
      list: { rows: [], total: 0 },
      batches: [
        {
          id: "job",
          simulated: false,
          created_at: "2026-12-24T04:00:00.000Z",
          members: items.map((i) => i.snapshot.key),
        },
      ],
      items: items.map((i) => ({ ...i })),
      status: { status: "done", requests: 3, hits: 0, ceiling: 9, price: null, tasks },
    };
    return Response.json(responses[op] ?? {});
  });

  render(<Directory searchEnabled />);

  // 打开历史批次
  const batchSelect = await screen.findByLabelText("切换历史批次");
  fireEvent.change(batchSelect, { target: { value: "job" } });

  // 切换到「🔴 待人工确认 (3)」Tab
  const manualTab = await screen.findByRole("button", { name: /待人工确认 \(3\)/ });
  fireEvent.click(manualTab);

  // 第 1 家：自动带出同域 ops 邮箱；第 1 次保存邮箱故意失败后保留现场，重试成功
  await screen.findByDisplayValue("https://oti-1.example.org");
  await screen.findByDisplayValue("ops@oti-1.example.org");
  fireEvent.click(screen.getByRole("button", { name: "保存官网与邮箱并下一家" }));
  await screen.findByText("保存失败");

  // 官网已保存但邮箱失败，第 1 家进入仅官网 Tab 或继续处理：点「仅找到官网」补填并重试保存邮箱
  fireEvent.click(screen.getByRole("button", { name: /仅找到官网 · 无邮箱 \(1\)/ }));
  fireEvent.click(screen.getByRole("button", { name: "补填邮箱" }));
  const mailInput1 = await screen.findByPlaceholderText("ops@company.com / info@company.com");
  fireEvent.change(mailInput1, { target: { value: "ops@oti-1.example.org" } });
  fireEvent.click(screen.getByRole("button", { name: "保存官网与邮箱并下一家" }));

  // 回到待人工确认处理第 2 家（无候选邮箱，手动填邮箱后保存）
  fireEvent.click(await screen.findByRole("button", { name: /待人工确认 \(2\)/ }));
  await screen.findByDisplayValue("https://oti-2.example.org");
  const mailInput2 = screen.getByPlaceholderText("ops@company.com / info@company.com");
  fireEvent.change(mailInput2, { target: { value: "transeas.djp@djpowers.com" } });
  fireEvent.click(screen.getByRole("button", { name: "保存官网与邮箱并下一家" }));

  // 自动前进到第 3 家：测试点击「没找到官网」自动移出待人工确认并就近展示批次提示
  await screen.findByDisplayValue("https://oti-3.example.org");
  fireEvent.click(screen.getByRole("button", { name: "没找到官网" }));

  await waitFor(() => {
    expect(screen.getByRole("button", { name: /已自动完成 · 有邮箱 \(2\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /未找到 \/ 已跳过 \(1\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /待人工确认 \(0\)/ })).toBeTruthy();
  });
  expect(screen.getByText(/已标记「Company 3」为未找到，已自动切换下一家/)).toBeTruthy();
  expect(items[1].review).toMatchObject({
    email: "transeas.djp@djpowers.com",
    source: "https://oti-2.example.org",
  });
});
