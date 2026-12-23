import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { Directory } from "@/components/directory/directory";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("keeps a failed save, then advances through three companies without waiting for list refresh", async () => {
  const items = [1, 2, 3].map((n) => ({
    snapshot: {
      key: "OTI-" + n,
      fields: { 公司名称: "Company " + n },
      raw: { Name: "Company " + n },
      logs: [],
    },
    review: null,
    history: [],
  }));
  const tasks = Object.fromEntries(
    items.map(({ snapshot: { key } }) => [
      key,
      {
        state: "待复核",
        findings: [
          {
            points: 85,
            pages: [],
            time: "2026-01-01",
            candidate: {
              url: "https://" + key + ".example.org",
              evidence: "https://example.org",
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
  let failed = false;
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const { op, key, review } = JSON.parse(String(init.body));
    if (op === "list" && failed) return new Promise(() => {});
    if (op === "review") {
      if (review.decision === "已确认邮箱" && !failed) {
        failed = true;
        return Response.json({ error: "保存失败" }, { status: 409 });
      }
      Object.assign(
        items.find((i) => i.snapshot.key === key)!,
        { review: { ...review, time: Date.now() }, applied: 1 },
      );
    }
    return Response.json(
      (
        {
          list: { rows: [], total: 0 },
          batches: [{ id: "job", members: items }],
          items,
          review: items,
          status: { status: "done", tasks },
          emails:
            key === "OTI-2"
              ? []
              : [
                  { email: "sales@" + key + ".example.org", source: "https://example.org" },
                  { email: "info@other.example.org", source: "https://example.org/contact" },
                ],
        } as Record<string, unknown>
      )[op],
    );
  });
  render(<Directory searchEnabled />);
  await screen.findByText(/正式 .*3 家/);
  fireEvent.change(screen.getByLabelText("核验批次"), { target: { value: "job" } });
  for (const n of [1, 2, 3]) {
    await screen.findByDisplayValue("https://OTI-" + n + ".example.org");
    fireEvent.click(screen.getByText("确认官网并查找邮箱"));
    if (n === 2) {
      await screen.findByText(/未发现公开商务邮箱/);
      const email = screen.getByLabelText("公开商务邮箱");
      const source = screen.getByLabelText(/邮箱来源网址/);
      const submit = screen.getByText("确认邮箱并继续");
      fireEvent.change(email, { target: { value: " transeas.djp@djpowers.com " } });
      fireEvent.click(submit);
      expect(document.activeElement).toBe(source);
      expect(screen.getByText(/还需要邮箱来源网址/)).toBeTruthy();
      fireEvent.change(source, { target: { value: "http://localhost" } });
      fireEvent.click(submit);
      expect(screen.getByText(/请填写以 https/)).toBeTruthy();
      fireEvent.change(source, { target: { value: " https://www.djpowers.com/locations.php " } });
    } else {
      await screen.findByDisplayValue("info@other.example.org");
      await screen.findByDisplayValue("https://example.org/contact");
      expect(screen.getByRole("alert")).toBeTruthy();
    }
    fireEvent.click(screen.getByText("确认邮箱并继续"));
    if (n === 1) {
      await screen.findByText("保存失败");
      fireEvent.click(screen.getByText("确认邮箱并继续"));
    }
  }
  await waitFor(() => expect(screen.getByText("本批已处理完毕")).toBeTruthy());
  expect(items[1].review).toMatchObject({
    email: "transeas.djp@djpowers.com",
    source: "https://www.djpowers.com/locations.php",
  });
  expect((screen.getByLabelText("切换企业") as HTMLSelectElement).value).toBe("2");
});
