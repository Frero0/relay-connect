import type { Lang } from "./i18n";
export function read<T>(
  key: string,
  fallback: T,
  session = false,
  scope = "",
): T {
  try {
    return (
      JSON.parse(
        (session ? sessionStorage : localStorage).getItem(
          "relay-connect:" + (session ? scope + ":" : "") + key,
        ) || "null",
      ) ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function write(
  key: string,
  value: unknown,
  session = false,
  scope = "",
) {
  try {
    (session ? sessionStorage : localStorage).setItem(
      "relay-connect:" + (session ? scope + ":" : "") + key,
      JSON.stringify(value),
    );
    return true;
  } catch {
    return false;
  }
}
export interface Participant {
  id: string;
  name: string;
}
export function participant(): Participant {
  const value = read<Participant | null>("participant", null, true);
  return value && typeof value.id === "string" && typeof value.name === "string"
    ? value
    : { id: crypto.randomUUID(), name: "" };
}
export interface Prefs {
  lang: Lang;
  theme: "light" | "dark" | "system";
  favorites: string[];
}
export function preferences(): Prefs {
  const v = read<Partial<Prefs>>("preferences", {});
  return {
    lang: v.lang === "it" ? "it" : "en",
    theme: ["light", "dark"].includes(v.theme || "") ? v.theme! : "system",
    favorites: Array.isArray(v.favorites)
      ? v.favorites.filter((x) => typeof x === "string")
      : [],
  };
}
export function unread(last: number, seen: number | undefined) {
  return last > (seen || 0);
}
export function drafts(scope = "") {
  const value = read<unknown>("drafts", {}, true, scope);
  return Object.fromEntries(
    Object.entries(
      value && typeof value === "object" && !Array.isArray(value) ? value : {},
    ).filter(
      ([k, v]) =>
        /^[\w-]{1,150}$/.test(k) && typeof v === "string" && v.length <= 4000,
    ),
  ) as Record<string, string>;
}
export function seenRooms(scope = "") {
  const value = read<unknown>("seen", {}, true, scope);
  return Object.fromEntries(
    Object.entries(
      value && typeof value === "object" && !Array.isArray(value) ? value : {},
    ).filter(
      ([k, v]) =>
        /^[\w-]{1,150}$/.test(k) && Number.isSafeInteger(v) && Number(v) >= 0,
    ),
  ) as Record<string, number>;
}
