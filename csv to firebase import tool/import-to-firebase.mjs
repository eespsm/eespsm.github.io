import fs from "node:fs";
import { parse } from "csv-parse/sync";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, setDoc } from "firebase/firestore";

// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyA5CpyDWzFGx3Hwh8Ng7AdP-O5cfs1OTcU",
  authDomain: "component-inventory-v2.firebaseapp.com",
  projectId: "component-inventory-v2",
  storageBucket: "component-inventory-v2.firebasestorage.app",
  messagingSenderId: "132155124654",
  appId: "1:132155124654:web:bf0fe28ef4702f7443763f",
  measurementId: "G-CHXJVGZ1N3"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const csvText = fs.readFileSync("./data_lama.csv", "utf8");
const rows = parse(csvText, {
  columns: true,
  skip_empty_lines: true,
  trim: true
});

// Kelompokkan berdasarkan Part Number (jika 1 item punya banyak lokasi)
const grouped = new Map();

for (const row of rows) {
  const partNumber = row.part_number || row["Part Number"];
  if (!partNumber) continue;

  const engPartNumber = row.eng_part_number || row["Engineering Part Number"] || "";
  const description = row.description || row["Item Description"] || "";
  const uom = row.uom || row["UOM"] || "pcs";
  const minStock = parseInt(row.min_stock || row["Min Stock"] || "0", 10) || 0;
  const location = row.location || row["Location"] || "UNASSIGNED";
  const qty = Math.max(0, parseInt(row.qty || row["Qty"] || "0", 10) || 0);

  if (!grouped.has(partNumber)) {
    grouped.set(partNumber, {
      partNumber,
      engPartNumber,
      description,
      uom,
      minStock,
      stocks: []
    });
  }

  const item = grouped.get(partNumber);
  const existingLoc = item.stocks.find((s) => s.location === location);
  if (existingLoc) {
    existingLoc.qty = qty;
  } else {
    item.stocks.push({ location, qty });
  }
}

console.log(`Mengunggah ${grouped.size} komponen unik ke Firestore...`);

for (const [partNumber, data] of grouped.entries()) {
  // Gunakan Part Number yang dibersihkan sebagai ID dokumen agar tidak duplikat saat import ulang
  const safeDocId = partNumber.replace(/[\/\\.#$\[\]]/g, "_");
  await setDoc(doc(db, "components", safeDocId), data, { merge: true });
}

console.log("Selesai! Semua data berhasil masuk ke Firestore.");
console.log("Kembalikan Rules Firestore seperti semula");
process.exit(0);