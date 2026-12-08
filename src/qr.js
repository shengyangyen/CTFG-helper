import qrcode from "qrcode";

export function qrMatrix(text) {
  const q = qrcode.create(text, { errorCorrectionLevel: "M" });
  const { size, data } = q.modules;
  let bits = "";
  for (let i = 0; i < data.length; i++) bits += data[i] ? "1" : "0";
  return { size, bits };
}

export function qrSvg(text, px = 600) {
  const { size, bits } = qrMatrix(text);
  const n = size + 4;
  let d = "";
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (bits[r * size + c] === "1") d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
