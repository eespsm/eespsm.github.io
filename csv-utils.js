export const CSV_HEADERS = [
  "part_number",
  "eng_part_number",
  "description",
  "location",
  "qty",
  "uom",
  "min_stock"
];

export function buildSafeDocId(partNumber) {
  return String(partNumber || "").trim().replace(/[\/\\.#$\[\]]/g, "_");
}

export function escapeCsvField(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function generateComponentsCsv(components) {
  const lines = [CSV_HEADERS.join(",")];

  const sorted = [...(components || [])].sort((a, b) =>
    String(a.partNumber || "").localeCompare(String(b.partNumber || ""))
  );

  for (const item of sorted) {
    const stocks = Array.isArray(item.stocks) && item.stocks.length > 0
      ? item.stocks
      : [{ location: "UNASSIGNED", qty: 0 }];

    for (const stock of stocks) {
      const row = [
        item.partNumber || "",
        item.engPartNumber || "",
        item.description || "",
        stock.location || "UNASSIGNED",
        Math.max(0, Number(stock.qty || 0)),
        item.uom || "pcs",
        Math.max(0, Number(item.minStock || 0))
      ];
      lines.push(row.map(escapeCsvField).join(","));
    }
  }

  return lines.join("\r\n");
}

export function parseCsvText(rawText) {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  const rows = [];
  let currentRow = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField.trim());
      currentField = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  if (rows.length === 0) {
    return { headers: [], records: [] };
  }

  const headers = rows[0].map((h) => h.trim());
  const records = rows.slice(1).map((cols) => {
    const obj = {};
    headers.forEach((header, idx) => {
      obj[header] = cols[idx] ?? "";
    });
    return obj;
  });

  return { headers, records };
}

export function groupRowsToComponents(records) {
  const grouped = new Map();
  let skippedRows = 0;
  let validRows = 0;

  for (const row of records || []) {
    const partNumber = String(row.part_number || row["Part Number"] || "").trim();
    if (!partNumber) {
      skippedRows++;
      continue;
    }

    const docId = buildSafeDocId(partNumber);
    if (!docId) {
      skippedRows++;
      continue;
    }

    const engPartNumber = String(
      row.eng_part_number || row["Engineering Part Number"] || ""
    ).trim();
    const description = String(
      row.description || row["Item Description"] || ""
    ).trim();
    const uom = String(row.uom || row["UOM"] || "pcs").trim() || "pcs";
    const minStock = Math.max(
      0,
      Number.parseInt(row.min_stock || row["Min Stock"] || "0", 10) || 0
    );
    const location = String(row.location || row["Location"] || "UNASSIGNED").trim() || "UNASSIGNED";
    const qty = Math.max(
      0,
      Number.parseInt(row.qty || row["Qty"] || "0", 10) || 0
    );

    if (!grouped.has(docId)) {
      grouped.set(docId, {
        partNumber,
        engPartNumber,
        description,
        uom,
        minStock,
        stocks: []
      });
    }

    const item = grouped.get(docId);
    const existingLoc = item.stocks.find((s) => s.location === location);
    if (existingLoc) {
      existingLoc.qty = qty;
    } else {
      item.stocks.push({ location, qty });
    }

    validRows++;
  }

  return {
    importedMap: grouped,
    validRows,
    skippedRows
  };
}

export function computeImportDiff(existingComponents, importedMap) {
  const existingIds = new Set((existingComponents || []).map((c) => c.id));
  const toCreate = [];
  const toUpdate = [];

  for (const [docId, data] of importedMap.entries()) {
    if (existingIds.has(docId)) {
      toUpdate.push({ id: docId, data });
    } else {
      toCreate.push({ id: docId, data });
    }
  }

  const toDelete = (existingComponents || []).filter((c) => !importedMap.has(c.id));

  return {
    toCreate,
    toUpdate,
    toDelete,
    totalUniqueSkus: importedMap.size
  };
}

export function getExportFilename(date = new Date()) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `components_export_${yyyy}-${mm}-${dd}.csv`;
}

export function downloadCsvFile(csvText, filename = getExportFilename()) {
  const blob = new Blob(["\uFEFF" + csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
