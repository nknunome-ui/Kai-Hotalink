// 外部から来た入居者情報（画面の入力・AI の出力）を安全な形に整える。
import {
  ACUTE_RISK_IDS,
  BEHAVIOR_IDS,
  CARE_LEVEL_LABELS,
  INDEPENDENCE_LABELS,
  MOBILITY_LABELS,
  PROFILE_FIELDS,
  emptyProfile,
  LEGACY_DEMENTIA_TO_INDEPENDENCE,
  type AcuteRiskId,
  type BehaviorId,
  type CareLevel,
  type IndependenceLevel,
  type Evidence,
  type Mobility,
  type ProfileField,
  type ResidentProfile,
} from "./types";
import { medicalItem, normalizeNeeds, type MedicalCareId } from "./medical";

const MOBILITY: Mobility[] = ["independent", "supervision", "partial", "full", "bedridden"];

const bool = (v: unknown) => v === true;
const intIn = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

export function normalizeProfile(input: unknown): ResidentProfile {
  const base = emptyProfile();
  if (!input || typeof input !== "object") return base;
  const i = input as Record<string, unknown>;
  const ph = (i.physical ?? {}) as Record<string, unknown>;
  const c = (i.cognition ?? {}) as Record<string, unknown>;
  const r = (i.risk ?? {}) as Record<string, unknown>;

  const age = i.age === null || i.age === undefined || i.age === "" ? null : intIn(i.age, 0, 130, 0);

  return {
    age,
    careLevel: intIn(i.careLevel, 0, 7, 0) as CareLevel,
    medical: normalizeNeeds(i.medical),
    physical: {
      mobility: MOBILITY.includes(ph.mobility as Mobility) ? (ph.mobility as Mobility) : "independent",
      fallsLastYear: intIn(ph.fallsLastYear, 0, 99, 0),
    },
    cognition: {
      independence:
        c.independence !== undefined
          ? (intIn(c.independence, 0, 7, 0) as IndependenceLevel)
          : LEGACY_DEMENTIA_TO_INDEPENDENCE[intIn(c.dementiaLevel, 0, 4, 0)],
      ...(Object.fromEntries(BEHAVIOR_IDS.map((id) => [id, bool(c[id])])) as Record<BehaviorId, boolean>),
      // 以前の「見守り・付き添いの要求」は「ナースコール頻回・見守り要求」にまとめた
      frequentCalls: bool(c.frequentCalls) || bool(c.attentionDemand),
    },
    behaviorNote: typeof i.behaviorNote === "string" ? i.behaviorNote.slice(0, 1000) : "",
    risk: Object.fromEntries(ACUTE_RISK_IDS.map((id) => [id, bool(r[id])])) as Record<AcuteRiskId, boolean>,
    summary: typeof i.summary === "string" ? i.summary.slice(0, 4000) : "",
  };
}

const LEGACY_FIELDS: Record<string, ProfileField> = {
  dementiaLevel: "independence",
  attentionDemand: "frequentCalls",
  suction: "suctionOral",
  gastrostomy: "tubeGastric",
  dialysis: "hemodialysis",
};

/** AI が返した根拠を、知っている項目だけ・短く整えて残す（1項目1件） */
export function normalizeEvidence(input: unknown): Evidence[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<ProfileField>();
  const out: Evidence[] = [];
  for (const e of input) {
    if (!e || typeof e !== "object") continue;
    const { quote, source } = e as Record<string, unknown>;
    // 以前の項目名（suction・gastrostomy・dialysis）で保存された根拠も読む
    const field = LEGACY_FIELDS[String((e as Record<string, unknown>).field)] ?? (e as Record<string, unknown>).field;
    if (!PROFILE_FIELDS.includes(field as ProfileField) || seen.has(field as ProfileField)) continue;
    if (typeof quote !== "string" || !quote.trim()) continue;
    seen.add(field as ProfileField);
    out.push({
      field: field as ProfileField,
      quote: quote.trim().slice(0, 160),
      source: typeof source === "string" && source.trim() ? source.trim().slice(0, 80) : "資料",
    });
  }
  return out;
}

const YES_NO = (v: boolean) => (v ? "あり" : "なし");

/** 医療的ケアの必要度を表示用の文字にする */
export function needText(id: MedicalCareId, need: ResidentProfile["medical"][MedicalCareId]): string {
  if (need === "none") return "不要";
  if (!medicalItem(id).night) return "必要";
  return need === "night" ? "夜間も必要" : "日中のみ必要";
}

/** 項目の値を画面表示用の文字にする（AI の値と比べて見せるため） */
export function fieldText(p: ResidentProfile, f: ProfileField): string {
  switch (f) {
    case "age":
      return p.age === null ? "不明" : `${p.age}歳`;
    case "careLevel":
      return CARE_LEVEL_LABELS[p.careLevel];
    case "mobility":
      return MOBILITY_LABELS[p.physical.mobility];
    case "fallsLastYear":
      return `${p.physical.fallsLastYear}回`;
    case "independence":
      return INDEPENDENCE_LABELS[p.cognition.independence].replace(/（.*）/, "");
    default:
      if ((BEHAVIOR_IDS as string[]).includes(f)) return YES_NO(p.cognition[f as BehaviorId]);
      if ((ACUTE_RISK_IDS as string[]).includes(f)) return YES_NO(p.risk[f as AcuteRiskId]);
      return needText(f as MedicalCareId, p.medical[f as MedicalCareId]);
  }
}
