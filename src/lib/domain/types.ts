// HotaLink のドメイン型。サーバー・クライアント両方から使う純粋な型定義。
import type { Insistence, InsistenceWeight } from "./insistence";
import {
  emptyNeeds,
  MEDICAL_IDS,
  type CareCapacities,
  type MedicalCapabilities,
  type MedicalCareId,
  type MedicalNeeds,
  type NurseStaffing,
} from "./medical";
import type { RelationRisk } from "./relation";

/** 要介護度: 0=自立, 1-2=要支援1-2, 3-7=要介護1-5 */
export type CareLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const CARE_LEVEL_LABELS: Record<CareLevel, string> = {
  0: "自立",
  1: "要支援1",
  2: "要支援2",
  3: "要介護1",
  4: "要介護2",
  5: "要介護3",
  6: "要介護4",
  7: "要介護5",
};

export type Mobility =
  | "independent"
  | "supervision"
  | "partial"
  | "full"
  | "bedridden";

export const MOBILITY_LABELS: Record<Mobility, string> = {
  independent: "自立",
  supervision: "見守り",
  partial: "一部介助",
  full: "全介助",
  bedridden: "寝たきり",
};

/** 認知症高齢者の日常生活自立度: 0=自立, 1=I, 2=IIa, 3=IIb, 4=IIIa, 5=IIIb, 6=IV, 7=M */
export type IndependenceLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const INDEPENDENCE_LABELS: Record<IndependenceLevel, string> = {
  0: "自立",
  1: "Ⅰ",
  2: "Ⅱa",
  3: "Ⅱb",
  4: "Ⅲa",
  5: "Ⅲb",
  6: "Ⅳ",
  7: "M",
};

/** 日常生活自立度の目安（画面の補足に出す） */
export const INDEPENDENCE_HINTS: Record<IndependenceLevel, string> = {
  0: "認知症の症状はない",
  1: "何らかの認知症はあるが、日常生活はほぼ自立",
  2: "家庭外で、日常生活に支障がある症状が多少ある（見守りがあれば自立）",
  3: "家庭内でも、日常生活に支障がある症状が多少ある（見守りがあれば自立）",
  4: "日中を中心に、介護を必要とする症状がときどきある",
  5: "夜間を中心に、介護を必要とする症状がときどきある",
  6: "介護を必要とする症状が頻繁にあり、常に目を離せない",
  7: "著しい精神症状や問題行動があり、専門医療が必要",
};

/** 認知・行動の点数（自立度ごと） */
export const INDEPENDENCE_POINTS: Record<IndependenceLevel, number> = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 8 };

/** 以前の「認知症の程度」（0=なし〜4=専門医療が必要）を自立度に読み替える */
export const LEGACY_DEMENTIA_TO_INDEPENDENCE: IndependenceLevel[] = [0, 2, 4, 6, 7];

/** 認知・行動面の症状（BPSD・行動上の課題）。状態の確認（ステップ2）と家族面談（B-2）で同じ一覧を使う。
 *  points は判定の「認知・行動」の点数 */
export const BEHAVIORS = [
  { id: "aggression", label: "暴言・威圧的な言動", points: 3, hint: "罵倒、怒鳴る、脅すなど、言葉や態度での攻撃（手は出ない）" },
  { id: "violence", label: "暴力（叩く・蹴るなど）", points: 6, hint: "叩く・蹴る・噛む・つねる・物を投げるなど、身体への攻撃" },
  { id: "wandering", label: "徘徊・離設", points: 2, hint: "歩き回る、無断で外に出ようとする、帰宅願望で出ていこうとする" },
  { id: "careRefusal", label: "介護拒否", points: 1, hint: "入浴・更衣・排泄・服薬などを強く拒む" },
  { id: "uncleanBehavior", label: "不潔行為", points: 1, hint: "弄便、おむつ外し、トイレ以外での排泄" },
  { id: "nightDisturbance", label: "昼夜逆転・夜間の不穏・大声", points: 1, hint: "昼夜逆転、夜間に騒ぐ・叫ぶ" },
  { id: "delusion", label: "被害妄想・物盗られ妄想", points: 2, hint: "「財布を盗られた」「意地悪された」などの訴え、幻覚" },
  { id: "dangerousBehavior", label: "自己抜去・異食などの危険行為", points: 3, hint: "点滴・胃ろう・管を抜く、異食、柵越え、自傷、火の不始末" },
  { id: "interference", label: "他の入居者への干渉", points: 2, hint: "他の入居者の部屋に入る、口論や物の取り合い" },
  { id: "sexualHarassment", label: "セクハラ（性的な言動）", points: 2, hint: "職員や他の入居者への性的な発言・接触" },
  { id: "frequentCalls", label: "ナースコール頻回・見守り要求", points: 1, hint: "ナースコールや職員を呼ぶ回数がとても多い、常に付き添いを求める" },
] as const;
export type BehaviorId = (typeof BEHAVIORS)[number]["id"];
export const BEHAVIOR_IDS: BehaviorId[] = BEHAVIORS.map((b) => b.id);
export const behaviorLabel = (id: BehaviorId) => BEHAVIORS.find((b) => b.id === id)!.label;

/** 急変・事故のリスク。当てはまれば、急変時の対応をご家族と事前に決めておく */
export const ACUTE_RISK_ITEMS = [
  { id: "aspiration", label: "誤嚥・むせ込みがある（誤嚥性肺炎の経験を含む）", category: "medical", hint: "誤嚥、むせ込み、誤嚥性肺炎" },
  { id: "recurrentFever", label: "発熱を繰り返す", category: "medical", hint: "発熱を繰り返す、尿路感染症をくり返す" },
  { id: "recentHospitalization", label: "直近6か月以内に入院・急変があった", category: "medical", hint: "直近6か月以内の入院・救急搬送・急変" },
  { id: "unstableCondition", label: "持病が不安定（心不全・発作・血圧の変動など）", category: "medical", hint: "心不全の増悪、てんかん発作、血圧や血糖の大きな変動" },
  { id: "fractureHistory", label: "骨折の経験がある・骨粗しょう症", category: "physical", hint: "骨折の既往、骨粗しょう症" },
  { id: "anticoagulant", label: "血液をサラサラにする薬を飲んでいる", category: "physical", hint: "抗凝固薬・抗血小板薬（ワーファリンなど）。転んだときに出血しやすい" },
] as const;
export type AcuteRiskId = (typeof ACUTE_RISK_ITEMS)[number]["id"];
export const ACUTE_RISK_IDS: AcuteRiskId[] = ACUTE_RISK_ITEMS.map((r) => r.id);

/** 入居者の状態。AI が資料から抽出し、施設が確認・修正する。 */
export interface ResidentProfile {
  age: number | null;
  careLevel: CareLevel;
  medical: MedicalNeeds;
  physical: {
    mobility: Mobility;
    fallsLastYear: number; // 直近1年の転倒回数
  };
  /** 認知症の程度と、認知・行動面の症状（BEHAVIORS） */
  cognition: { independence: IndependenceLevel } & Record<BehaviorId, boolean>;
  /** 一覧にない症状・行動（自由記述） */
  behaviorNote: string;
  /** 急変・事故のリスク（ACUTE_RISK_ITEMS） */
  risk: Record<AcuteRiskId, boolean>;
  /** 資料から読み取った補足（病名・服薬など、判定には使わず表示用） */
  summary: string;
}

const falses = <K extends string>(ids: K[]) => Object.fromEntries(ids.map((id) => [id, false])) as Record<K, boolean>;

export function emptyProfile(): ResidentProfile {
  return {
    age: null,
    careLevel: 0,
    medical: emptyNeeds(),
    physical: { mobility: "independent", fallsLastYear: 0 },
    cognition: { independence: 0, ...falses(BEHAVIOR_IDS) },
    behaviorNote: "",
    risk: falses(ACUTE_RISK_IDS),
    summary: "",
  };
}

/** 受け入れの可否: 受け入れる / 施設内で検討する（判定は C まで） / 受け入れない（判定 D・E） */
export type Accept = "yes" | "review" | "no";

export const ACCEPT_LABELS: Record<Accept, string> = { yes: "受け入れる", review: "検討", no: "受け入れない" };

/** 施設の受け入れ範囲（足切り条件の元になる） */
export interface Acceptance {
  /** 看護師の配置体制 */
  nurseStaffing: NurseStaffing;
  /** 医療的ケアごとの受け入れ（日中・夜間） */
  medical: MedicalCapabilities;
  /** 人数に上限がある医療的ケア（任意） */
  capacity: CareCapacities;
  /** 要介護度ごとの受け入れ（自立〜要介護5） */
  careLevels: Record<CareLevel, Accept>;
  acceptsBedridden: Accept;
  /** 認知症高齢者の日常生活自立度ごとの受け入れ */
  independenceLevels: Record<IndependenceLevel, Accept>;
  /** 認知・行動面の症状ごとの受け入れ */
  behaviors: Record<BehaviorId, Accept>;
  /** 定期連絡の体制 */
  regularContact: RegularContact;
  /** 随時連絡の体制（どの程度の変化から連絡するか） */
  adhocContact: AdhocContact;
}

/** 定期連絡: 毎日 / 週2回 / 週1回 / 月1回 / なし（変化があったときのみ）。数字が大きいほど頻繁 */
export const REGULAR_CONTACTS = [
  { value: "none", label: "定期連絡なし（変化があったときのみ）", short: "定期連絡なし", rank: 0 },
  { value: "monthly", label: "月に1回程度", short: "月1回", rank: 1 },
  { value: "weekly", label: "週に1回程度", short: "週1回", rank: 2 },
  { value: "twiceWeekly", label: "週に2回程度", short: "週2回", rank: 3 },
  { value: "daily", label: "毎日", short: "毎日", rank: 4 },
] as const;
export type RegularContact = (typeof REGULAR_CONTACTS)[number]["value"];

/** 随時連絡: どの程度の変化から連絡するか。数字が大きいほど細かく連絡する */
export const ADHOC_CONTACTS = [
  { value: "major", label: "特別な変化があった場合のみ（転倒・発熱・救急搬送など）", short: "特別な変化のみ", rank: 0 },
  { value: "moderate", label: "中程度以上の変化があった場合（すり傷・あざ・食事量の減少など）", short: "中程度以上の変化", rank: 1 },
  { value: "minor", label: "小さな変化でも都度連絡（元気がないなど）", short: "小さな変化でも都度", rank: 2 },
  { value: "diary", label: "バイタルや活動などを、連絡帳のように毎日連絡", short: "連絡帳のように毎日", rank: 3 },
] as const;
export type AdhocContact = (typeof ADHOC_CONTACTS)[number]["value"];

export type PresetId = "standard" | "medical" | "dementia";
export type GapSensitivity = "low" | "normal" | "high";

export interface Weights {
  medical: number;
  physical: number;
  cognition: number;
}

/** リスク点（0〜100）の境目。点数がこの値未満なら該当判定。 */
export interface Thresholds {
  a: number;
  b: number;
  c: number;
}

export interface FacilitySettings {
  facilityName: string;
  /** 家族アンケートの案内（紙）に載せる窓口の名前と電話番号 */
  contactDesk: string;
  contactPhone: string;
  acceptance: Acceptance;
  preset: PresetId;
  weights: Weights;
  thresholds: Thresholds;
  gapSensitivity: GapSensitivity;
  /** こだわりの強さを、カスハラ予測にどのくらい足すか（以前の設定には無い → 「少し足す」） */
  insistenceWeight: InsistenceWeight;
}

export type Grade = "A" | "B" | "C" | "D" | "E";

export const GRADE_MEANINGS: Record<Grade, { meaning: string; next: string }> = {
  A: { meaning: "問題なく受け入れ可能", next: "通常どおり契約へ" },
  B: { meaning: "条件付きで受け入れ可能", next: "同意書・事前説明をしてから契約" },
  C: { meaning: "要検討", next: "面談で追加確認" },
  D: { meaning: "受け入れ困難", next: "原因の項目を解消できるか検討" },
  E: { meaning: "受け入れ不可", next: "他施設の案内など" },
};

/** knockout: 受け入れ範囲外（D・E） / review: 施設が「検討」にしている項目（C まで） */
export type ReasonImpact = "knockout" | "review" | "high" | "medium" | "condition";
export type Category = "medical" | "physical" | "cognition";

export const CATEGORY_LABELS: Record<Category, string> = {
  medical: "医療",
  physical: "身体・転倒",
  cognition: "認知・行動",
};

export interface Reason {
  category: Category;
  impact: ReasonImpact;
  text: string;
  /** 施設が取れる対応の提案（古い判定記録には無い） */
  action?: string;
}

export type GapLevel = "大" | "中" | "小";

export interface Gap {
  questionId: string;
  level: GapLevel;
  magnitude: number;
  /** perception: ご家族の認識と資料の差（状態を軽く見ている）。無ければ希望と施設の方針のずれ */
  kind?: "perception";
  /** 施設に表示する「事前に説明すべき点」 */
  explain: string;
}

export interface GeneratedDocument {
  kind: "fall-consent" | "emergency-policy" | "special-clauses";
  title: string;
  body: string;
}

export interface JudgmentResult {
  grade: Grade;
  riskScore: number; // 0〜100（足切りに当たった場合も参考値として計算）
  categoryScores: Record<Category, number>; // 各 0〜10
  reasons: Reason[];
  gaps: Gap[];
  wishes: string[]; // リスク扱いしない家族の希望
  documents: GeneratedDocument[];
  surveyAnswered: boolean;
  /** 判定2: カスハラ発生予測スコア（以前の判定記録には無い） */
  relation?: RelationRisk;
  /** 判定したときの状態のまとめ（レポートの印刷に使う。以前の判定記録には無い） */
  snapshot?: JudgmentSnapshot;
  /** こだわりの強さ（以前の判定記録には無い。面談もアンケートもなければ null） */
  insistence?: Insistence | null;
}

/** 判定したときの状態のまとめ */
export interface JudgmentSnapshot {
  /** 要介護度・自立度・移動・医療的ケア・症状・急変リスクなど（見出しと値） */
  facts: { label: string; value: string }[];
  /** ご家族の認識と資料の比較（0 が軽い。max が一番重い段階） */
  perception: PerceptionRow[];
  /** 面談でご家族に確認すること（面談の画面に出ているものと同じ。以前の判定記録には無い） */
  checklist?: string[];
  /** 家族面談を記録した日時（記録がなければ無い） */
  interviewedAt?: string;
}

export interface PerceptionRow {
  item: string;
  family: string;
  familyLevel: number;
  actual: string;
  actualLevel: number;
  max: number;
  /** 軽い側・重い側の目盛りの言葉 */
  ends: [string, string];
}

/** AI が根拠を示す対象の項目（判定に使う項目。医療的ケアは medical.ts の項目 ID） */
export const PROFILE_FIELDS: ProfileField[] = [
  "age",
  "careLevel",
  ...MEDICAL_IDS,
  "mobility",
  "fallsLastYear",
  "independence",
  ...BEHAVIOR_IDS,
  ...ACUTE_RISK_IDS,
];
export type ProfileField =
  | "age"
  | "careLevel"
  | MedicalCareId
  | "mobility"
  | "fallsLastYear"
  | "independence"
  | BehaviorId
  | AcuteRiskId;

/** AI が項目の値を決めた根拠（資料からの抜き書き） */
export interface Evidence {
  field: ProfileField;
  quote: string;
  source: string;
}

export const regularContactRank = (v: RegularContact) => REGULAR_CONTACTS.find((x) => x.value === v)!.rank;
export const adhocContactRank = (v: AdhocContact) => ADHOC_CONTACTS.find((x) => x.value === v)!.rank;
/** 小さな変化でも連絡する体制か */
export const contactsMinorChanges = (acc: Acceptance) => adhocContactRank(acc.adhocContact) >= 2;
/** 定期連絡をしているか */
export const hasRoutineReport = (acc: Acceptance) => acc.regularContact !== "none";

/** 夜間も看護師がいるか（ご家族への説明・同意書の文案に使う） */
export const hasNightNurse = (acc: Acceptance) => acc.nurseStaffing === "24h";
/** 看取りに対応しているか */
export const offersEndOfLife = (acc: Acceptance) => acc.medical.terminalCare === "both" || acc.medical.terminalCare === "day";
