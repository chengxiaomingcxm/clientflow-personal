import JSZip from "jszip";
import { Workbook, type Worksheet, type Cell } from "exceljs";
import { headers, type Fields, type Company, type Item } from "./model";
function value(cell: Cell) {
  if (cell.type === 6) throw Error("请将公式转为值后导入 " + cell.address);
  if (cell.value instanceof Date) return cell.value.toISOString().slice(0, 10);
  // Keep Excel's encoded control characters stable across inline/shared strings.
  return Array.from(cell.text, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 && ![9, 10, 13].includes(code)
      ? "_x" + code.toString(16).toUpperCase().padStart(4, "0") + "_"
      : ch;
  })
    .join("")
    .trim();
}
function read(sheet: Worksheet, start: number, required: string[]) {
  const names: string[] = [];
  sheet.getRow(start).eachCell((cell, i) => {
    names[i] = value(cell);
  });
  if (
    required.some((k) => !names.includes(k)) ||
    new Set(names.filter(Boolean)).size !== names.filter(Boolean).length
  )
    throw Error(sheet.name + " 表头缺失或重复，请核对模板");
  const rows: { line: number; fields: Fields }[] = [];
  sheet.eachRow((row, line) => {
    if (line <= start) return;
    const fields: Fields = {};
    names.forEach((key, i) => {
      if (key) fields[key] = value(row.getCell(i));
    });
    if (Object.values(fields).some(Boolean)) rows.push({ line, fields });
  });
  return rows;
}
export async function parseBook(buffer: ArrayBuffer) {
  const book = new Workbook();
  // Some producers use absolute table targets. ExcelJS resolves relative targets only.
  const archive = await JSZip.loadAsync(buffer);
  let patched = false;
  for (const file of archive.file(/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/)) {
    const xml = await file.async("string");
    const fixed = xml.replaceAll('Target="/xl/tables/', 'Target="../tables/');
    if (fixed !== xml) {
      archive.file(file.name, fixed);
      patched = true;
    }
  }
  await book.xlsx.load(patched ? await archive.generateAsync({ type: "arraybuffer" }) : buffer);
  const main = book.getWorksheet("企业名录");
  const rawSheet = book.getWorksheet(main ? "OTI原始清单" : "OTI List");
  if (!rawSheet) throw Error("未找到 OTI 原始清单");
  const rawRows = read(rawSheet, main ? 1 : 2, [
    "Organization Number",
    "Name",
    "Nation",
    "City",
    "NVOCC",
    "FF",
  ]);
  const rawMap = new Map<string, Fields>();
  const errors: string[] = [];
  for (const { fields: r, line } of rawRows) {
    const id = r["Organization Number"];
    if (!/^\d+$/.test(id)) {
      errors.push("原始清单第 " + line + " 行编号缺失或无效");
      continue;
    }
    const key = "OTI-" + id.padStart(6, "0");
    if (rawMap.has(key)) {
      errors.push("原始清单第 " + line + " 行编号重复 " + key);
      continue;
    }
    rawMap.set(key, r);
  }
  const logSheet = book.getWorksheet("跟进日志");
  const logs = new Map<string, Fields[]>();
  if (logSheet)
    for (const { fields: l } of read(logSheet, 1, ["客户编号"])) {
      const key = l.客户编号;
      logs.set(key, [...(logs.get(key) ?? []), l]);
    }
  const rows = main
    ? read(main, 1, headers)
    : rawRows.map(({ line, fields: r }) => ({
        line,
        fields: {
          客户编号: r["Organization Number"]
            ? "OTI-" + r["Organization Number"].padStart(6, "0")
            : "",
          公司名称: r.Name,
          国家: r.Nation,
          城市: r.City,
          电话: r.Phone,
          联系人: r["QI 1"],
          职位: r["QI 1 Title"],
          来源链接: "FMC",
          备注: r["QI 1"] ? "FMC QI 1" : "",
        } as Fields,
      }));
  const companies: Company[] = rows.map(({ line, fields }) => {
    const key = fields.客户编号;
    const raw = rawMap.get(key) ?? {};
    if (main && key.startsWith("OTI-") && !raw.Name)
      errors.push("名录第 " + line + " 行缺少对应登记资料");
    return { key, line, fields, raw, logs: logs.get(key) ?? [] };
  });
  return { book, companies, errors };
}
function writeTable(book: Workbook, name: string, columns: string[], rows: Fields[]) {
  const sheet = book.addWorksheet(name);
  sheet.addRow(columns);
  for (const row of rows) sheet.addRow(columns.map((k) => String(row[k] ?? "")));
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rows.length + 1), column: columns.length },
  };
  sheet.columns.forEach((c) => {
    c.width = 22;
  });
  sheet.getRow(1).font = { bold: true };
  return sheet;
}
export async function exportBook(
  companies: Company[],
  items: Item[],
  template?: Workbook,
  simulated = false,
) {
  const book = template ?? new Workbook();
  const main = book.getWorksheet("企业名录");
  if (main) {
    const indices = new Map<string, number>();
    main.getRow(1).eachCell((cell, i) => indices.set(value(cell), i));
    const map = new Map(companies.map((c) => [c.key, c]));
    main.eachRow((row, line) => {
      if (line === 1) return;
      const key = value(row.getCell(indices.get("客户编号")!));
      const company = map.get(key);
      if (!company) return;
      for (const h of headers) {
        const cell = row.getCell(indices.get(h)!);
        const next = company.fields[h];
        if (next && !value(cell)) cell.value = String(next);
        else if (next && next !== value(cell) && ["官网", "公开商务邮箱"].includes(h))
          throw Error("原件与名录有不同人工值，请先核对 " + key + " " + h);
      }
      map.delete(key);
    });
    for (const c of map.values()) {
      const row = main.addRow([]);
      for (const h of headers) row.getCell(indices.get(h)!).value = String(c.fields[h] ?? "");
    }
  } else
    writeTable(
      book,
      "企业名录",
      headers,
      companies.map((c) => c.fields),
    );
  if (template && !main && book.getWorksheet("OTI List")) {
    const raw = book.getWorksheet("OTI List")!;
    raw.name = "OTI原始清单";
    raw.spliceRows(1, 1);
  }
  const log = book.getWorksheet("跟进日志");
  if (log) {
    const keys: string[] = [];
    log.getRow(1).eachCell((cell, n) => {
      keys[n - 1] = value(cell);
    });
    const known = new Set(
      read(log, 1, ["客户编号"]).map((r) => JSON.stringify(keys.map((k) => r.fields[k] || ""))),
    );
    for (const company of companies)
      for (const entry of company.logs) {
        const values = keys.map((k) => entry[k] || "");
        if (!known.has(JSON.stringify(values))) {
          log.addRow(values);
          known.add(JSON.stringify(values));
        }
      }
  }
  const previous = book.getWorksheet("核验明细");
  if (previous) book.removeWorksheet(previous.id);
  const detail = items.flatMap((i) =>
    [...i.history, ...(i.review ? [i.review] : [])].map((r) => ({
      客户编号: i.snapshot.key,
      模式: simulated ? "模拟 · 不可用于联系" : "人工",
      候选网址: r.candidate.url,
      状态: i.undone ? "已撤销" : r.decision,
      得分: String(r.score.total),
      分项: JSON.stringify(r.score.matches),
      冲突: r.score.conflicts.join("、"),
      证据: r.candidate.evidence,
      采集时间: r.time,
      错误: r.error ?? "",
      人工决定: r.decision,
      邮箱: r.email ?? "",
      邮箱出处: r.source ?? "",
    })),
  );
  writeTable(
    book,
    "核验明细",
    "客户编号,模式,候选网址,状态,得分,分项,冲突,证据,采集时间,错误,人工决定,邮箱,邮箱出处".split(
      ",",
    ),
    detail,
  );
  return book.xlsx.writeBuffer();
}
