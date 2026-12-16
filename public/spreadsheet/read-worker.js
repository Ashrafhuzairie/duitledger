// Parse workbooks away from the page and its session storage. Only plain
// cell values leave this short-lived worker. Do not return formulas or HTML.
importScripts("/spreadsheet/xlsx.full.min.js");
self.onmessage = ({ data }) => {
  try {
    const book = XLSX.read(data, {
      type: "array",
      cellDates: true,
      cellHTML: false,
      cellFormula: false,
      sheetRows: 20001,
    });
    if (book.SheetNames.length > 30) throw new Error();
    let cells = 0,
      characters = 0;
    const sheets = [];
    for (const name of book.SheetNames) {
      const sheet = book.Sheets[name];
      if (!sheet?.["!ref"]) continue;
      const { s, e } = XLSX.utils.decode_range(
        sheet["!fullref"] || sheet["!ref"],
      );
      if (e.r >= 20000 || e.c >= 128) throw new Error();
      cells += (e.r - s.r + 1) * (e.c - s.c + 1);
      if (cells > 500000) throw new Error();
      const rows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        raw: true,
        defval: "",
        blankrows: false,
      });
      sheets.push(
        rows
          .map((row) =>
            row
              .map((cell) => {
                const value =
                  cell instanceof Date
                    ? cell.getFullYear() +
                      "-" +
                      String(cell.getMonth() + 1).padStart(2, "0") +
                      "-" +
                      String(cell.getDate()).padStart(2, "0")
                    : String(cell ?? "");
                characters += value.length;
                if (characters > 10000000 || value.length > 32768)
                  throw new Error();
                return '"' + value.replaceAll('"', '""') + '"';
              })
              .join(","),
          )
          .join("\n"),
      );
    }
    self.postMessage(sheets);
  } catch {
    self.postMessage(null);
  }
};
