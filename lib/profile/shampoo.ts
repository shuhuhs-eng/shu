export const SHAMPOO_OPTIONS = [
  { value: "side", label: "サイド" },
  { value: "back", label: "バック" },
  { value: "both", label: "両方可" },
] as const;

export type ShampooStyle = (typeof SHAMPOO_OPTIONS)[number]["value"];

export function isShampooStyle(value: unknown): value is ShampooStyle {
  return SHAMPOO_OPTIONS.some((option) => option.value === value);
}

export function shampooLabel(value: unknown): string | null {
  return SHAMPOO_OPTIONS.find((option) => option.value === value)?.label ?? null;
}
