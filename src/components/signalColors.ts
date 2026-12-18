import type { RelationSignal } from "@/lib/domain/relation";

/** カスハラ予測の信号の色（明るい色。丸は淡い地色に濃い文字、バーははっきりした色） */
export const SIGNAL_STYLE: Record<RelationSignal, { bg: string; fg: string; bar: string }> = {
  safe: { bg: "#e4f6ea", fg: "#1f8a4f", bar: "#3cb371" },
  caution: { bg: "#fff3d1", fg: "#b8650a", bar: "#f5a524" },
  danger: { bg: "#ffe6e3", fg: "#d63b30", bar: "#f2645b" },
};
