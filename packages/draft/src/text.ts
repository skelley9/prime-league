/** Lowercase, strip accents and punctuation: "Martín Dihigo" -> "martin dihigo". */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const tokens = (s: string): string[] => fold(s).split(" ").filter(Boolean);
