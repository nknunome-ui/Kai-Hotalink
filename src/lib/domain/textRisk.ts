import type { Resident } from "./records";
// 自由記述の AI 解析（判定2 カスハラ予測スコアの材料）。
// AI は自由記述から「所見」を抜き書きするだけで、点数は決まったルール（強さ × 5 点、合計 30 点まで）で付ける。
// 所見は根拠の抜き書きと一緒に見せ、スタッフが「該当しない」で外せる。

export const FINDING_KINDS = [
  { id: "aggressive", label: "攻撃的な表現", hint: "強い言葉、威圧、脅し、相手をののしる表現" },
  { id: "blame", label: "他人のせいにする傾向", hint: "うまくいかなかったことを、施設・病院・職員だけのせいにする" },
  { id: "excessive", label: "過大な要求", hint: "施設の通常の範囲を超える対応・特別扱い・頻繁な連絡を求める" },
  { id: "zeroRisk", label: "ゼロリスク志向", hint: "転倒やケガが一切起きないことを求める、事故＝施設の過失と考える" },
  { id: "familyConflict", label: "親族の不和", hint: "親族間で意見が割れている、後から口を出す親族がいる" },
  { id: "money", label: "金銭の心配", hint: "費用の負担者があいまい、支払いへの不安、金銭をめぐる対立" },
  { id: "selfRefusal", label: "ご本人の拒否", hint: "ご本人が入居や介護を拒んでいる、まだ知らされていない" },
  { id: "careRisk", label: "医療・行動のリスク", hint: "資料にない病状・服薬・危険な行動・事故の経緯など、ケアの上で注意が要ること" },
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number]["id"];
export const FINDING_IDS: FindingKind[] = FINDING_KINDS.map((k) => k.id);
export const findingLabel = (k: FindingKind) => FINDING_KINDS.find((x) => x.id === k)!.label;

export interface TextFinding {
  kind: FindingKind;
  /** 1=弱い 2=はっきり 3=強い */
  strength: 1 | 2 | 3;
  /** 根拠の抜き書き（原文のまま） */
  quote: string;
  /** どの記録から来たか（例: アンケート問14、面談 A-5 所感メモ） */
  source: string;
}

/** 解析にかける自由記述（どこに書かれたかの名前つき） */
export interface TextSource {
  source: string;
  text: string;
}

export interface TextAnalysis {
  at: string;
  model: string;
  /** 解析した文章のハッシュ。文章が変わったら解析し直す */
  hash: string;
  findings: TextFinding[];
  /** スタッフが「該当しない」で外した所見（findingKey） */
  dismissed: string[];
}

export const POINTS_PER_STRENGTH = 5;
/** 強さの表示（1=弱 2=中 3=強） */
export const STRENGTH_LABELS: Record<TextFinding["strength"], string> = { 1: "弱", 2: "中", 3: "強" };
export const MAX_TEXT_POINTS = 30;

/** 所見を見分けるキー（外した所見を、解析し直しても覚えておくため） */
export const findingKey = (f: Pick<TextFinding, "kind" | "quote">) => `${f.kind}:${f.quote.slice(0, 60)}`;

/** 外していない所見 */
export function activeFindings(a: TextAnalysis | null | undefined): TextFinding[] {
  if (!a) return [];
  return a.findings.filter((f) => !a.dismissed.includes(findingKey(f)));
}

/** AI が返した所見を、知っている種類だけ・短く整えて残す */
export function normalizeFindings(input: unknown, sources: TextSource[]): TextFinding[] {
  if (!Array.isArray(input)) return [];
  const out: TextFinding[] = [];
  for (const raw of input.slice(0, 20)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (!FINDING_IDS.includes(r.kind as FindingKind)) continue;
    const quote = typeof r.quote === "string" ? r.quote.trim().slice(0, 120) : "";
    if (!quote) continue;
    const strength = Math.max(1, Math.min(3, Math.round(Number(r.strength) || 1))) as TextFinding["strength"];
    const named = typeof r.source === "string" ? r.source.trim() : "";
    // 根拠がどの記録にあるかは、抜き書きを含む記録から決める（AI の答えより確か）
    const found = sources.find((s) => s.text.includes(quote.slice(0, 20)));
    const source = found?.source ?? (sources.some((s) => s.source === named) ? named : "自由記述");
    if (out.some((f) => findingKey(f) === findingKey({ kind: r.kind as FindingKind, quote }))) continue;
    out.push({ kind: r.kind as FindingKind, strength, quote, source });
  }
  return out;
}

/** 同じ種類の所見をまとめたもの（同じ内容で二重に点数を付けないため） */
export interface FindingGroup {
  kind: FindingKind;
  /** まとめた所見のうち、いちばん強いもの */
  strength: TextFinding["strength"];
  findings: TextFinding[];
}

/** 所見を種類ごとにまとめる（強い順、同じ強さなら件数の多い順） */
export function groupFindings(findings: TextFinding[]): FindingGroup[] {
  const groups = new Map<FindingKind, FindingGroup>();
  for (const f of findings) {
    const g = groups.get(f.kind);
    if (g) {
      g.findings.push(f);
      g.strength = Math.max(g.strength, f.strength) as TextFinding["strength"];
    } else groups.set(f.kind, { kind: f.kind, strength: f.strength, findings: [f] });
  }
  return [...groups.values()].sort((a, b) => b.strength - a.strength || b.findings.length - a.findings.length);
}

/** 点数は種類ごとに1回（いちばん強い所見の強さ × 5 点）。合計が 30 点を超える分は切り捨てる */
export function findingPoints(findings: TextFinding[]): { group: FindingGroup; points: number }[] {
  let left = MAX_TEXT_POINTS;
  return groupFindings(findings).map((group) => {
    const points = Math.min(left, group.strength * POINTS_PER_STRENGTH);
    left -= points;
    return { group, points };
  });
}

/** 入居者の記録から、解析にかける自由記述を集める */
export function collectTextSources(r: Pick<Resident, "profile" | "interviewNotes" | "priorFacilityNotes" | "interview" | "survey">): TextSource[] {
  const out: TextSource[] = [];
  const push = (source: string, text: string | undefined | null) => {
    if (text && text.trim()) out.push({ source, text: text.trim() });
  };
  push("状態の確認：補足", r.profile?.summary);
  push("状態の確認：その他の症状・行動", r.profile?.behaviorNote);
  push("面談メモ", r.interviewNotes);
  push("前施設・ケアマネからの申し送り", r.priorFacilityNotes);
  const iv = r.interview;
  if (iv) {
    push("面談 A-1 その他", iv.attitudeNote);
    push("面談 A-2 その他", iv.leaveNote);
    push("面談 A-3 その他", iv.demandNote);
    push("面談 A-4 その他", iv.familyNote);
    push("面談 A-5 所感メモ", iv.staffConcernNote);
    push("面談 B-2 その他", iv.bpsdNote);
    push("面談 B-3 補足", iv.consentNote);
  }
  const a = r.survey?.submittedAt ? r.survey.answers : null;
  if (a) {
    const t = (id: string) => (typeof a[id] === "string" ? (a[id] as string) : "");
    push("アンケート問13（ご本人の性格・こだわり）", t("v_personality"));
    push("アンケート問14（これまでの病院・施設の対応）", t("v_pastServices"));
    push("アンケート問20（心配なこと・ご要望）", t("v_concerns"));
    // 以前のアンケートの自由記述
    push("アンケート（入居を考えた理由）", t("f_reason"));
    push("アンケート（ご要望）", t("f_requests"));
    push("アンケート（これまで困ったこと）", t("q8_pastExperience"));
    for (const k of Object.keys(a).sort()) {
      if (k.startsWith("v_") && k.endsWith("_other")) push(`アンケート「その他」（${k.slice(2, -6)}）`, t(k));
    }
  }
  return out;
}
