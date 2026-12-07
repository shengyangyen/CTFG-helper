export function taipeiDate(now = new Date()) {
  const t = new Date(now.getTime() + 8 * 3600 * 1e3);
  return t.toISOString().slice(0, 10);
}

export function taipeiIso(now = new Date()) {
  const t = new Date(now.getTime() + 8 * 3600 * 1e3);
  return t.toISOString().replace("Z", "+08:00").replace(/\.\d{3}/, "");
}
