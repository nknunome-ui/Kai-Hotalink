// 家族面談・見学・相談のときに、スタッフが入力する記録（面談時入力フォームの A・B 項目）。
// A はご家族の言動・態度、B はご本人の状態。点数付けは判定の段階で行う。
import { neededItems } from "./medical";
import { ACUTE_RISK_ITEMS, BEHAVIORS, type BehaviorId, type ResidentProfile } from "./types";

/** A-1. 面談時の態度・言葉遣い（複数選択） */
export const ATTITUDES = [
  { value: "highPressure", label: "高圧的・タメ口" },
  { value: "interrupts", label: "説明を遮る・自分の話ばかりする" },
  { value: "condescending", label: "スタッフを見下す発言があった" },
  { value: "cooperative", label: "協力的・傾聴姿勢あり" },
] as const;
export type Attitude = (typeof ATTITUDES)[number]["value"];

/** A-2〜A-4 の選択肢。points はカスハラ予測スコアへの加点（マイナスは減点）。複数選べる */
export interface ScoredOption<T extends string> {
  value: T;
  label: string;
  /** 具体的な言動のイメージ（画面の補足） */
  example: string;
  points: number;
}

/** A-2. 前の施設・サービスから移る理由（複数選択） */
export const LEAVE_REASONS = [
  { value: "medicalNeeds", label: "医療依存度の増加・退院のため", example: "「前の施設で医療対応ができない」「病院から退院を打診された」", points: 0 },
  { value: "homeLimit", label: "自宅介護の限界（介護疲れ・共倒れ防止）", example: "「自宅で看てきたが限界」「仕事と両立できない」", points: -5 },
  { value: "early", label: "困る前に・早めの入居（将来への備え）", example: "「まだ暮らせるが念のため」「親の介護が始まる前に」", points: 10 },
  { value: "complaint", label: "前の施設・病院への不満・トラブル", example: "「前の対応が悪かった」「スタッフを信用できない」", points: 15 },
  { value: "evicted", label: "前の施設からの退去打診・短期間での転々", example: "「出ていくよう言われた」「1年以内に複数の施設を移動」", points: 25 },
] as const satisfies readonly ScoredOption<string>[];
export type LeaveReason = (typeof LEAVE_REASONS)[number]["value"];

/** A-3. 施設への期待・要求の水準（複数選択） */
export const DEMAND_LEVELS = [
  { value: "followsPolicy", label: "施設の方針に従う（協力的）", example: "ルールや限界に納得して協力的", points: -5 },
  { value: "reportEveryInjury", label: "細かい報告・連絡を都度求める", example: "「小さなあざ・変化でもその都度すぐ電話してほしい」", points: 10 },
  { value: "specialTreatment", label: "個別対応・特別扱いを強く希望する", example: "時間変更、職員の指名、面会・持ち込みルールの例外を求める", points: 15 },
  { value: "zeroRisk", label: "事故ゼロや回復への過度な期待がある", example: "「プロだから転倒させないで」「歩けるようにして」", points: 20 },
  { value: "delegateAll", label: "家族の役割まで丸投げする傾向がある", example: "通院・買い物・補充も「お金を払うので全部任せる」", points: 10 },
] as const satisfies readonly ScoredOption<string>[];
export type DemandLevel = (typeof DEMAND_LEVELS)[number]["value"];

/** A-4. 親族間の関係（複数選択） */
export const FAMILY_RELATIONS = [
  { value: "keyPersonDecides", label: "キーパーソンに決定権があり、親族間もまとまっている", example: "", points: -5 },
  { value: "othersInterfere", label: "他の親族（兄弟・配偶者など）が口を出す・意見が割れている", example: "方針のちゃぶ台返し、後出しのクレーム", points: 15 },
  { value: "distantRelative", label: "普段関わらない「遠方・疎遠な親族」がいる", example: "面談に同席せず介護にもノータッチ。急変・看取りのときに突然現れやすい", points: 15 },
  { value: "keyPersonUninvolved", label: "キーパーソンが非協力的・連絡が取りにくい（丸投げ傾向）", example: "緊急時の判断や補充が滞る", points: 10 },
  { value: "money", label: "費用負担・金銭管理に不安や親族間の揉め事がある", example: "負担者があいまい、通帳管理の対立、滞納の心配", points: 20 },
] as const satisfies readonly ScoredOption<string>[];
export type FamilyRelation = (typeof FAMILY_RELATIONS)[number]["value"];

/** 1つの設問で選んだ選択肢の点数の合計（多く選んでも +25 点・−10 点まで） */
export function scoredTotal<T extends string>(options: readonly ScoredOption<T>[], selected: T[]): number {
  const sum = options.filter((o) => selected.includes(o.value)).reduce((s, o) => s + o.points, 0);
  return Math.max(-10, Math.min(25, sum));
}

/** B-2. BPSD（周辺症状）: 状態の確認（ステップ2）と同じ一覧（複数選択。「とくになし」は空の配列） */
export const BPSD_ITEMS = BEHAVIORS.map((b) => ({ value: b.id, label: b.label }));
export type Bpsd = BehaviorId;

/** B-3. ご本人の入居への納得度（単一選択） */
export const CONSENTS = [
  { value: "agreed", label: "納得している" },
  { value: "somewhat", label: "なんとなく納得している" },
  { value: "willExplain", label: "入居までに説明する（まだ伝えていない）" },
  { value: "notAgreed", label: "納得していない（入居を拒んでいる）" },
  { value: "cannotConfirm", label: "認知症などのため確認が難しい" },
] as const;
export type Consent = (typeof CONSENTS)[number]["value"];

/** 以前の B-3. 急変・事故リスク（単一選択）。いまは状態の確認（ステップ2）で入力する。以前の記録を読むために残す */
export const ACUTE_RISKS = [
  { value: "high", label: "高（頻繁な転倒・誤嚥・発熱あり）" },
  { value: "medium", label: "中（時々あり）" },
  { value: "low", label: "低（安定している）" },
] as const;
export type AcuteRisk = (typeof ACUTE_RISKS)[number]["value"];

export interface Interview {
  attitudes: Attitude[];
  /** A-1 その他（録音・細かい詮索など） */
  attitudeNote: string;
  leaveReasons: LeaveReason[];
  leaveNote: string;
  demands: DemandLevel[];
  demandNote: string;
  familyRelations: FamilyRelation[];
  familyNote: string;
  /** A-5. 相談員の所感 1（安全そう）〜 5（かなり要注意） */
  staffConcern: 1 | 2 | 3 | 4 | 5 | null;
  /** A-5. 所感メモ（言葉にした違和感） */
  staffConcernNote: string;
  bpsd: Bpsd[];
  /** B-2 の一覧にない症状（自由記述） */
  bpsdNote: string;
  /** B-3. ご本人の入居への納得度 */
  consent: Consent | null;
  consentNote: string;
  /** 以前の記録の B-3（急変・事故リスク）。いまの画面では入力しない */
  acuteRisk: AcuteRisk | null;
  recordedAt: string;
  recordedBy: string;
}

export function emptyInterview(): Omit<Interview, "recordedAt" | "recordedBy"> {
  return {
    attitudes: [],
    attitudeNote: "",
    leaveReasons: [],
    leaveNote: "",
    demands: [],
    demandNote: "",
    familyRelations: [],
    familyNote: "",
    staffConcern: null,
    staffConcernNote: "",
    bpsd: [],
    bpsdNote: "",
    consent: null,
    consentNote: "",
    acuteRisk: null,
  };
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const pick = <T extends string>(options: readonly { value: T }[], v: unknown): T | null =>
  options.some((o) => o.value === v) ? (v as T) : null;
const pickMany = <T extends string>(options: readonly { value: T }[], v: unknown): T[] =>
  Array.isArray(v) ? options.filter((o) => v.includes(o.value)).map((o) => o.value) : [];

/** 画面から来た面談の記録を、知っている選択肢だけに整える */
export function normalizeInterview(input: unknown): Omit<Interview, "recordedAt" | "recordedBy"> {
  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const concern = Number(i.staffConcern);
  return {
    attitudes: pickMany(ATTITUDES, i.attitudes),
    attitudeNote: str(i.attitudeNote, 1000),
    // 以前の記録は1つだけ選ぶ形（leaveReason・demandLevel・familyRelation）だった
    leaveReasons: pickMany(LEAVE_REASONS, i.leaveReasons ?? (i.leaveReason ? [i.leaveReason] : [])),
    leaveNote: str(i.leaveNote, 1000),
    demands: pickMany(DEMAND_LEVELS, i.demands ?? (i.demandLevel ? [i.demandLevel] : [])),
    demandNote: str(i.demandNote, 1000),
    familyRelations: pickMany(FAMILY_RELATIONS, i.familyRelations ?? (i.familyRelation ? [i.familyRelation] : [])),
    familyNote: str(i.familyNote, 1000),
    staffConcern: Number.isInteger(concern) && concern >= 1 && concern <= 5 ? (concern as Interview["staffConcern"]) : null,
    staffConcernNote: str(i.staffConcernNote, 1000),
    bpsd: pickMany(BPSD_ITEMS, i.bpsd),
    bpsdNote: str(i.bpsdNote, 1000),
    consent: pick(CONSENTS, i.consent),
    consentNote: str(i.consentNote, 1000),
    acuteRisk: pick(ACUTE_RISKS, i.acuteRisk),
  };
}

export const labelOfOption = (options: readonly { value: string; label: string }[], v: string | null) =>
  options.find((o) => o.value === v)?.label ?? "未入力";

/**
 * 面談でご家族に確認すべき事項（資料・AI の読み取りから自動で作る）。
 * 資料の情報が今も正しいか、資料に書かれていないことは何かを確かめる。
 */
export function interviewChecklist(profile: ResidentProfile | null, uncertain: string[]): string[] {
  const out: string[] = [];
  if (profile) {
    for (const m of neededItems(profile.medical)) {
      out.push(
        `資料に「${m.label}」${m.night ? "（夜間も）" : ""}とある。いまも必要か、やり方や回数は変わっていないか`,
      );
    }
    if (profile.physical.fallsLastYear > 0) {
      out.push(`直近1年に${profile.physical.fallsLastYear}回の転倒がある。いつ・どんな場面で転んだか`);
    }
    const behaviors = BEHAVIORS.filter((b) => profile.cognition[b.id]).map((b) => b.label);
    if (behaviors.length > 0) {
      out.push(`認知・行動面の症状（${behaviors.join("・")}）が出やすい時間帯ときっかけ、いまの対応方法`);
    }
    const risks = ACUTE_RISK_ITEMS.filter((r) => profile.risk[r.id]).map((r) => r.label.replace(/（.*）$/, ""));
    if (risks.length > 0) {
      out.push(`急変・事故のリスク（${risks.join("・")}）について、最近の様子と、急変時にどうしてほしいか`);
    }
  }
  for (const u of uncertain) out.push(u);
  if (out.length === 0) out.push("資料にない病歴・服薬・アレルギーはないか");
  return out;
}
