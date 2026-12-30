// パイロット施設（実証導入）での結果の記録と、運営者向けの分析。
// 本契約の施設では使わない。運営者の画面には入居者の名前を出さない。

import type { RelationFactor, RelationSignal } from "./relation";
import type { Grade, JudgmentResult } from "./types";

// ---------- 施設が入力する「その後の結果」 ----------

export type OutcomeDecision = "accepted" | "declined" | "withdrawn" | "pending";
export type OutcomeTrouble = "none" | "minor" | "major";

export const DECISION_LABELS: Record<OutcomeDecision, string> = {
  accepted: "受け入れた",
  declined: "施設がお断りした",
  withdrawn: "ご本人・ご家族が辞退した",
  pending: "まだ決まっていない",
};

export const TROUBLE_LABELS: Record<OutcomeTrouble, string> = {
  none: "特になし",
  minor: "小さなトラブルがあった",
  major: "大きなトラブルがあった",
};

export const TROUBLE_KINDS = [
  { id: "family", label: "ご家族からの強い苦情・カスハラ" },
  { id: "behavior", label: "ご本人の行動（暴言・暴力・徘徊など）" },
  { id: "medical", label: "急変・事故・医療的な対応" },
  { id: "money", label: "費用・契約のこと" },
  { id: "leave", label: "退去・退去の申し出" },
] as const;
export type TroubleKind = (typeof TROUBLE_KINDS)[number]["id"];

export interface Outcome {
  decision: OutcomeDecision;
  /** 入居後のトラブル（受け入れたときだけ） */
  trouble: OutcomeTrouble | null;
  troubleKinds: TroubleKind[];
  updatedAt: string;
  updatedBy: string;
}

/** 画面から来た値を確かめて Outcome にする（おかしな値は null） */
export function parseOutcome(v: unknown, by: string, at: string): Outcome | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.decision !== "string" || !(o.decision in DECISION_LABELS)) return null;
  const decision = o.decision as OutcomeDecision;
  let trouble: OutcomeTrouble | null = null;
  let troubleKinds: TroubleKind[] = [];
  if (decision === "accepted" && typeof o.trouble === "string" && o.trouble in TROUBLE_LABELS) {
    trouble = o.trouble as OutcomeTrouble;
    if (trouble !== "none" && Array.isArray(o.troubleKinds)) {
      const ids = TROUBLE_KINDS.map((k) => k.id as string);
      troubleKinds = [...new Set(o.troubleKinds.filter((k): k is TroubleKind => typeof k === "string" && ids.includes(k)))];
    }
  }
  return { decision, trouble, troubleKinds, updatedAt: at, updatedBy: by };
}

// ---------- 運営者向けの分析 ----------

export interface PilotResidentInput {
  age: number | null;
  careLevel: string | null;
  createdAt: string;
  surveyAnswered: boolean;
  judgment: { at: string; result: JudgmentResult } | null;
  outcome: Outcome | null;
}

export interface PilotFacilityInput {
  id: string;
  name: string;
  residents: PilotResidentInput[];
}

const GRADES: Grade[] = ["A", "B", "C", "D", "E"];
const SIGNALS: RelationSignal[] = ["safe", "caution", "danger"];
const DECISIONS: OutcomeDecision[] = ["accepted", "declined", "withdrawn", "pending"];
const TROUBLES: OutcomeTrouble[] = ["none", "minor", "major"];

const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

export interface FacilityStats {
  id: string;
  name: string;
  residents: number;
  judged: number;
  surveyAnswered: number;
  withOutcome: number;
  grades: Record<Grade, number>;
  signals: Record<RelationSignal, number>;
}

export interface Ranked {
  text: string;
  count: number;
}

export interface PilotCase {
  no: number;
  facility: string;
  /** 「80代」のように10歳きざみ */
  ageBand: string;
  careLevel: string;
  judgedOn: string | null;
  grade: Grade | null;
  riskScore: number | null;
  signal: RelationSignal | null;
  relationScore: number | null;
  decision: OutcomeDecision | null;
  trouble: OutcomeTrouble | null;
  troubleKinds: TroubleKind[];
}

export interface PilotAnalysis {
  total: FacilityStats;
  facilities: FacilityStats[];
  /** 受け入れ判定の理由（問題点）でよく出るもの */
  topReasons: Ranked[];
  /** カスハラ予測で点数が付いた要因 */
  topRelationFactors: Ranked[];
  /** ご家族が実際より軽く見ていた項目 */
  topPerceptionGaps: Ranked[];
  /** 判定 × 実際の判断 */
  gradeByDecision: Record<Grade, Record<OutcomeDecision, number>>;
  /** 受け入れた人の、カスハラ予測 × 入居後のトラブル */
  signalByTrouble: Record<RelationSignal, Record<OutcomeTrouble, number>>;
  /** 受け入れた人の、判定 × 入居後のトラブル */
  gradeByTrouble: Record<Grade, Record<OutcomeTrouble, number>>;
  troubleKinds: Ranked[];
  cases: PilotCase[];
}

const ageBand = (age: number | null) => (age == null ? "—" : age >= 100 ? "100歳以上" : `${Math.floor(age / 10) * 10}代`);

/**
 * カスハラ予測の要因を、名前や自由記述の引用が出ない形にそろえる。
 * 面談の A-2〜A-4 は選んだ選択肢ごとに分ける。
 */
export function factorKeys(f: RelationFactor): string[] {
  if (f.source === "自由記述") return [`自由記述：${f.text.split("：")[0]}`];
  if (f.source === "ギャップ") return ["ご家族の認識と資料の差（係数を掛けた）"];
  if (f.source === "こだわり") return [`こだわりの強さ：${f.text.replace(/^こだわりの強さ：/, "").split("（")[0]}`];
  if (f.source === "所感") return [(f.points ?? 0) > 0 ? "相談員の所感：要注意寄り" : "相談員の所感：安全寄り"];
  const m = /^(A-\d [^：]+)：(.+)$/.exec(f.text);
  if (m) return m[2].split("、").map((label) => `${m[1]}：${label}`);
  return [f.text];
}

function rank(counts: Map<string, number>, limit: number): Ranked[] {
  return [...counts.entries()]
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, limit);
}

const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

function stats(id: string, name: string, residents: PilotResidentInput[]): FacilityStats {
  const s: FacilityStats = {
    id,
    name,
    residents: residents.length,
    judged: 0,
    surveyAnswered: 0,
    withOutcome: 0,
    grades: zero(GRADES),
    signals: zero(SIGNALS),
  };
  for (const r of residents) {
    if (r.surveyAnswered) s.surveyAnswered++;
    if (r.outcome) s.withOutcome++;
    if (!r.judgment) continue;
    s.judged++;
    s.grades[r.judgment.result.grade]++;
    const sig = r.judgment.result.relation?.signal;
    if (sig) s.signals[sig]++;
  }
  return s;
}

export function analyzePilot(facilities: PilotFacilityInput[]): PilotAnalysis {
  const all = facilities.flatMap((f) => f.residents);
  const reasons = new Map<string, number>();
  const factors = new Map<string, number>();
  const perception = new Map<string, number>();
  const kinds = new Map<string, number>();
  const gradeByDecision = Object.fromEntries(GRADES.map((g) => [g, zero(DECISIONS)])) as PilotAnalysis["gradeByDecision"];
  const signalByTrouble = Object.fromEntries(SIGNALS.map((s) => [s, zero(TROUBLES)])) as PilotAnalysis["signalByTrouble"];
  const gradeByTrouble = Object.fromEntries(GRADES.map((g) => [g, zero(TROUBLES)])) as PilotAnalysis["gradeByTrouble"];

  for (const r of all) {
    const res = r.judgment?.result;
    if (res) {
      // 同じ人の中で同じものは1回と数える
      new Set(res.reasons.filter((x) => x.impact !== "condition").map((x) => x.text)).forEach((t) => bump(reasons, t));
      new Set((res.relation?.factors ?? []).filter((x) => x.points === null || x.points > 0).flatMap(factorKeys)).forEach((t) =>
        bump(factors, t),
      );
      new Set((res.snapshot?.perception ?? []).filter((p) => p.familyLevel < p.actualLevel).map((p) => p.item)).forEach((t) =>
        bump(perception, t),
      );
    }
    const o = r.outcome;
    if (res && o) {
      gradeByDecision[res.grade][o.decision]++;
      if (o.decision === "accepted" && o.trouble) {
        gradeByTrouble[res.grade][o.trouble]++;
        const sig = res.relation?.signal;
        if (sig) signalByTrouble[sig][o.trouble]++;
      }
    }
    if (o?.decision === "accepted") for (const k of o.troubleKinds) bump(kinds, TROUBLE_KINDS.find((x) => x.id === k)!.label);
  }

  // 1件ずつの一覧（名前は出さない。判定した日の新しい順）
  const cases = facilities
    .flatMap((f) => f.residents.map((r) => ({ f, r })))
    .sort((a, b) => (b.r.judgment?.at ?? b.r.createdAt).localeCompare(a.r.judgment?.at ?? a.r.createdAt))
    .map(({ f, r }, i): PilotCase => ({
      no: i + 1,
      facility: f.name,
      ageBand: ageBand(r.age),
      careLevel: r.careLevel ?? "—",
      judgedOn: r.judgment ? r.judgment.at.slice(0, 10) : null,
      grade: r.judgment?.result.grade ?? null,
      riskScore: r.judgment?.result.riskScore ?? null,
      signal: r.judgment?.result.relation?.signal ?? null,
      relationScore: r.judgment?.result.relation ? Math.round(r.judgment.result.relation.score) : null,
      decision: r.outcome?.decision ?? null,
      trouble: r.outcome?.trouble ?? null,
      troubleKinds: r.outcome?.troubleKinds ?? [],
    }));

  return {
    total: stats("", "パイロット施設 合計", all),
    facilities: facilities.map((f) => stats(f.id, f.name, f.residents)),
    topReasons: rank(reasons, 15),
    topRelationFactors: rank(factors, 15),
    topPerceptionGaps: rank(perception, 10),
    gradeByDecision,
    signalByTrouble,
    gradeByTrouble,
    troubleKinds: rank(kinds, 10),
    cases,
  };
}
