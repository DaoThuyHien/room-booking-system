export const formatClubName = (name) => name?.toLocaleUpperCase("vi-VN");

export const clubSearchKey = (text) => (text ?? "")
  .toLocaleLowerCase("vi-VN")
  .normalize("NFD")
  .replace(/\p{M}/gu, "")
  .replace(/đ/g, "d");

export function formatOrganizationName(name, type) {
  // Handover and return records expose a unit name without its type.
  const isClub = type == null
    ? /^(clb|cau lac bo)\b/.test(clubSearchKey(name).trimStart())
    : type === "CLUB";
  return isClub ? formatClubName(name) : name;
}
