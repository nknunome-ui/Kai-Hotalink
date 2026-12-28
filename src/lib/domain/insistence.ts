// こだわりの強さ: ご家族の要望の多さと、アンケートの自由記入欄に書いた量から、弱・中・強で出す。
// 点数のルールは決まっていて、AI は使わない。カスハラ予測にどのくらい足すかは、施設が受け入れ設定で選ぶ。

import type { Interview } from "./interview";
import type { SurveyAnswers } from "./survey";

export type InsistenceLevel = "low" | "mid" | "high";
export type InsistenceWeight = "none" | "low" | "high";

export const INSISTENCE_LABELS: Record<InsistenceLevel, string> = { low: "弱", mid: "中", high: "強" };

export const INSISTENCE_WEIGHT_LABELS: Record<InsistenceWeight, string> = {
  none: "足さない",
  low: "少し足す（中 +5点・強 +10点）",
  high: "しっかり足す（中 +10点・強 +20点）",
};

/** カスハラ予測に足す点数 */
export const INSISTENCE_POINTS: Record<InsistenceWeight, Record<InsistenceLevel, number>> = {
  none: { low: 0, mid: 0, high: 0 },
  low: { low: 0, mid: 5, high: 10 },
  high: { low: 0, mid: 10, high: 20 },
};

export interface Insistence {
  level: InsistenceLevel;
  /** 要望の点（1件1点、6点まで）＋記入量の点（0〜3点） */
  score: number;
  /** 見つかった要望（画面とレポートに根拠として出す） */
  demands: string[];
  /** 自由記入欄に書いた文字数（空白を除く） */
  chars: number;
  textPoints: number;
}

const t = (v: unknown) => (typeof v === "string" ? v : "");
const len = (v: unknown) => t(v).replace(/\s/g, "").length;

/** アンケートで、選択肢にない希望を「その他」に書いたら要望として数える設問 */
const OTHER_DEMAND_QUESTIONS = ["v_regularContact", "v_adhocContact", "v_safetyBalance", "v_familyRole"];

/** 自由記入欄（名前・連絡先は除く） */
const FREE_TEXT_QUESTIONS = ["v_personality", "v_pastServices", "v_concerns", "f_reason", "f_requests", "q8_pastExperience"];

export function textPointsOf(chars: number): number {
  if (chars >= 800) return 3;
  if (chars >= 400) return 2;
  if (chars >= 150) return 1;
  return 0;
}

export function levelOf(score: number): InsistenceLevel {
  if (score >= 4) return "high";
  if (score >= 2) return "mid";
  return "low";
}

export function insistence(answers: SurveyAnswers | null, interview: Interview | null | undefined): Insistence | null {
  if (!answers && !interview) return null;
  const a = answers ?? {};
  const demands: string[] = [];
  const add = (cond: boolean, label: string) => cond && !demands.includes(label) && demands.push(label);

  // アンケート（V2）
  add(a.v_regularContact === "daily" || a.v_regularContact === "twiceWeekly", "定期の連絡を週2回以上希望");
  add(a.v_adhocContact === "small", "些細な変化でも都度の連絡を希望");
  add(a.v_adhocContact === "diary", "連絡帳のように細かい共有を希望");
  add(a.v_adhocContact === "anytime", "夜間・早朝でも即座の電話を希望");
  add(a.v_safetyBalance === "prevention", "事故が起きない徹底した見守りを希望");
  add(a.v_safetyBalance === "investigate", "事故の原因究明と再発防止策の報告を希望");
  add(a.v_familyRole === "facility" || a.v_familyRole === "delegateAll", "生活全般を施設に任せたい");
  for (const id of OTHER_DEMAND_QUESTIONS) {
    if (len(a[`${id}_other`]) > 0) add(true, "選択肢にない希望を「その他」に記入");
  }
  // 以前のアンケート
  add(a.f_reportFrequency === "daily", "毎日の様子の報告を希望");
  add(a.f_priority === "absoluteSafety", "事故が「絶対に」起きない安全管理を希望");
  add(a.q3_falls === "noInjury", "ケガが起きないことを強く希望");
  // 家族面談（A-3 要求の水準）
  const d = interview?.demands ?? [];
  add(d.includes("reportEveryInjury"), "面談：細かい報告・連絡を都度求める");
  add(d.includes("specialTreatment"), "面談：個別対応・特別扱いを強く希望");
  add(d.includes("zeroRisk"), "面談：事故ゼロや回復への過度な期待");
  add(d.includes("delegateAll"), "面談：家族の役割まで任せたい");

  const chars =
    FREE_TEXT_QUESTIONS.reduce((s, id) => s + len(a[id]), 0) +
    Object.keys(a)
      .filter((k) => k.startsWith("v_") && k.endsWith("_other"))
      .reduce((s, k) => s + len(a[k]), 0);
  const textPoints = textPointsOf(chars);
  const score = Math.min(6, demands.length) + textPoints;
  return { level: levelOf(score), score, demands, chars, textPoints };
}

export function insistenceText(i: Insistence): string {
  return `要望 ${i.demands.length}件・自由記入 ${i.chars.toLocaleString("ja-JP")}文字`;
}
