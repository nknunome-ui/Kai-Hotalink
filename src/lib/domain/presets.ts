import { normalizeCapabilities, normalizeCapacities } from "./medical";
import {
  ADHOC_CONTACTS,
  BEHAVIOR_IDS,
  REGULAR_CONTACTS,
  type Accept,
  type Acceptance,
  type BehaviorId,
  type FacilitySettings,
  type PresetId,
  type Thresholds,
  type Weights,
} from "./types";

export const PRESETS: Record<
  PresetId,
  { label: string; description: string; weights: Weights; thresholds: Thresholds }
> = {
  standard: {
    label: "標準",
    description: "認知・行動を 1.5 倍の重さで見る（医療・身体は 1）",
    weights: { medical: 1, physical: 1, cognition: 1.5 },
    thresholds: { a: 20, b: 40, c: 60 },
  },
  medical: {
    label: "医療重視",
    description: "医療的ケアに強い施設向け。医療項目の重みを下げる",
    weights: { medical: 0.6, physical: 1, cognition: 1.5 },
    thresholds: { a: 20, b: 40, c: 60 },
  },
  dementia: {
    label: "認知症ケア重視",
    description: "認知症ケアに強い施設向け。認知・行動項目の重みを下げる",
    weights: { medical: 1, physical: 1, cognition: 0.9 },
    thresholds: { a: 20, b: 40, c: 60 },
  },
};

/** 0〜size の段階のうち、max までを「受け入れる」、それより上を「受け入れない」にする */
function levelsUpTo(size: number, max: number): Record<number, Accept> {
  return Object.fromEntries(Array.from({ length: size + 1 }, (_, i) => [i, i <= max ? "yes" : "no"]));
}

const ACCEPTS: Accept[] = ["yes", "review", "no"];
/** 受け入れの可否を読む。以前の true/false も読み替える */
function acceptOf(v: unknown, fallback: Accept): Accept {
  if (ACCEPTS.includes(v as Accept)) return v as Accept;
  if (v === true) return "yes";
  if (v === false) return "no";
  return fallback;
}

/** 段階ごとの受け入れを読む。以前の「上限」（maxCareLevel など）だけの設定は、上限までを受け入れるに読み替える */
function levelsOf(v: unknown, size: number, legacyMax: unknown): Record<number, Accept> {
  if (v && typeof v === "object") {
    const m = v as Record<string, unknown>;
    return Object.fromEntries(Array.from({ length: size + 1 }, (_, i) => [i, acceptOf(m[i], "yes")]));
  }
  const max = Math.max(0, Math.min(size, Math.round(Number(legacyMax ?? size))));
  return levelsUpTo(size, Number.isFinite(max) ? max : size);
}

const allBehaviors = (a: Accept) => Object.fromEntries(BEHAVIOR_IDS.map((id) => [id, a])) as Record<BehaviorId, Accept>;

/**
 * 自立度ごとの受け入れを読む。以前の「認知症の程度」（0〜4 の5段階: dementiaLevels / maxDementiaLevel）で
 * 保存された設定は、対応する自立度に読み替える。
 */
function independenceOf(a: Record<string, unknown>): Acceptance["independenceLevels"] {
  if (a.independenceLevels && typeof a.independenceLevels === "object") {
    return levelsOf(a.independenceLevels, 7, null) as Acceptance["independenceLevels"];
  }
  const old = levelsOf(a.dementiaLevels, 4, a.maxDementiaLevel ?? 3);
  // 自立度 → 以前の5段階: 自立→なし, Ⅰ・Ⅱa→軽度, Ⅱb・Ⅲa→中等度, Ⅲb・Ⅳ→重度, M→専門医療
  const toOld = [0, 1, 1, 2, 2, 3, 3, 4];
  return Object.fromEntries(toOld.map((o, i) => [i, old[o]])) as Acceptance["independenceLevels"];
}

function behaviorsOf(a: Record<string, unknown>): Acceptance["behaviors"] {
  const m = (a.behaviors && typeof a.behaviors === "object" ? a.behaviors : {}) as Record<string, unknown>;
  const out = allBehaviors("yes");
  for (const id of BEHAVIOR_IDS) out[id] = acceptOf(m[id], "yes");
  // 以前の「暴言・暴力」を「暴言・威圧的な言動」と「暴力」に分けた。暴力は、以前の暴言・暴力の設定を引き継ぐ
  if (m.violence === undefined) out.violence = acceptOf(a.behaviors ? m.aggression : a.acceptsAggression, "no");
  // 以前の形: 徘徊・暴言暴力だけ受け入れの可否があった
  if (!a.behaviors) {
    out.wandering = acceptOf(a.acceptsWandering, "yes");
    out.aggression = acceptOf(a.acceptsAggression, "no");
  }
  return out;
}

const pickValue = <T extends string>(list: readonly { value: T }[], v: unknown): T | undefined => list.find((x) => x.value === v)?.value;

export function defaultAcceptance(): Acceptance {
  // よくある有料老人ホーム（看護師は日中のみ）を想定した初期値
  const medical = normalizeCapabilities({
    suctionOral: "day",
    oxygen: "both",
    tubeGastric: "both",
    tubeEnteric: "both",
    tubeNasal: "both",
    infusion: "day",
    urinaryCatheter: "both",
    stoma: "both",
    urostomy: "both",
    disimpaction: "both",
    insulin: "day",
    glucose: "day",
    pressureUlcer: "both",
    woundCare: "both",
    hemodialysis: "both",
    cancerPain: "both",
    pacemaker: "both",
    terminalCare: "both",
  });
  return {
    nurseStaffing: "day",
    medical,
    capacity: {},
    careLevels: levelsUpTo(7, 7) as Acceptance["careLevels"],
    acceptsBedridden: "yes",
    // 自立〜Ⅳ を受け入れ、M（専門医療が必要）は受け入れない
    independenceLevels: levelsUpTo(7, 6) as Acceptance["independenceLevels"],
    behaviors: { ...allBehaviors("yes"), aggression: "no", violence: "no" },
    regularContact: "monthly",
    adhocContact: "moderate",
  };
}

/**
 * 2026年12月に、認知・行動の重みを 1.5 倍にした。以前の初期値のまま保存されている重みは、新しい初期値に読み替える
 * （施設が自分で変えた重みはそのまま）。
 */
const OLD_PRESET_WEIGHTS: [Weights, Weights][] = [
  [{ medical: 1, physical: 1, cognition: 1 }, PRESETS.standard.weights],
  [{ medical: 0.6, physical: 1, cognition: 1 }, PRESETS.medical.weights],
  [{ medical: 1, physical: 1, cognition: 0.6 }, PRESETS.dementia.weights],
];
export function upgradeWeights(w: Weights | undefined): Weights | undefined {
  if (!w) return w;
  const hit = OLD_PRESET_WEIGHTS.find(([o]) => o.medical === w.medical && o.physical === w.physical && o.cognition === w.cognition);
  return hit ? { ...hit[1] } : w;
}

export function defaultSettings(facilityName = ""): FacilitySettings {
  const p = PRESETS.standard;
  return {
    facilityName,
    contactDesk: "入居相談窓口",
    contactPhone: "",
    acceptance: defaultAcceptance(),
    preset: "standard",
    weights: { ...p.weights },
    thresholds: { ...p.thresholds },
    gapSensitivity: "normal",
    insistenceWeight: "low",
  };
}

/** 設定値の範囲チェック。問題があればメッセージを返す。 */
export function validateSettings(s: FacilitySettings): string | null {
  const w = s.weights;
  for (const v of [w.medical, w.physical, w.cognition]) {
    if (typeof v !== "number" || !(v >= 0 && v <= 3)) return "重みは0〜3の範囲で指定してください";
  }
  if (w.medical + w.physical + w.cognition === 0) return "重みをすべて0にはできません";
  const t = s.thresholds;
  if (![t.a, t.b, t.c].every((v) => typeof v === "number" && v >= 0 && v <= 100)) {
    return "境目は0〜100の範囲で指定してください";
  }
  if (!(t.a <= t.b && t.b <= t.c)) return "境目は A ≦ B ≦ C の順にしてください";
  if (!["standard", "medical", "dementia"].includes(s.preset)) return "プリセットが正しくありません";
  if (!["low", "normal", "high"].includes(s.gapSensitivity)) return "ずれの表示感度が正しくありません";
  if (!["none", "low", "high"].includes(s.insistenceWeight)) return "こだわりの強さの足し方が正しくありません";
  if (typeof s.facilityName !== "string" || s.facilityName.length > 100) return "施設名が正しくありません";
  if (String(s.contactDesk ?? "").length > 50 || String(s.contactPhone ?? "").length > 30) return "窓口の名前か電話番号が長すぎます";
  return null;
}

/** 既知のキーだけを残す */
export function sanitizeSettings(s: FacilitySettings): FacilitySettings | null {
  if (!s || typeof s !== "object") return null;
  const a = s.acceptance ?? ({} as FacilitySettings["acceptance"]);
  return {
    facilityName: String(s.facilityName ?? "").slice(0, 100),
    contactDesk: String(s.contactDesk ?? "").slice(0, 50),
    contactPhone: String(s.contactPhone ?? "").slice(0, 30),
    preset: s.preset,
    gapSensitivity: s.gapSensitivity,
    insistenceWeight: s.insistenceWeight ?? "low",
    weights: {
      medical: Number(s.weights?.medical),
      physical: Number(s.weights?.physical),
      cognition: Number(s.weights?.cognition),
    },
    thresholds: { a: Number(s.thresholds?.a), b: Number(s.thresholds?.b), c: Number(s.thresholds?.c) },
    acceptance: sanitizeAcceptance(a as unknown as Record<string, unknown>),
  };
}

/**
 * 受け入れ範囲を整える。以前の形（suction・各項目の true/false・nightNurse）で
 * 保存された設定も、新しい形に置き換えて読む。
 */
export function sanitizeAcceptance(a: Record<string, unknown>): Acceptance {
  const b = (v: unknown) => v === true;
  const legacy = !a.medical || typeof a.medical !== "object";
  const staffing = (["24h", "day", "fiveDays", "weekdays", "none"] as const).find((x) => x === a.nurseStaffing);
  return {
    nurseStaffing: staffing ?? (legacy ? (a.nightNurse === true ? "24h" : "day") : "day"),
    medical: normalizeCapabilities(legacy ? null : a.medical, a),
    capacity: normalizeCapacities(a.capacity),
    careLevels: levelsOf(a.careLevels, 7, a.maxCareLevel) as Acceptance["careLevels"],
    acceptsBedridden: acceptOf(a.acceptsBedridden, "no"),
    independenceLevels: independenceOf(a),
    behaviors: behaviorsOf(a),
    // 以前の形: 「月1回程度の定期報告」「小さな変化でも連絡」の有無だけがあった
    regularContact: pickValue(REGULAR_CONTACTS, a.regularContact) ?? (b(a.routineReport) ? "monthly" : "none"),
    adhocContact: pickValue(ADHOC_CONTACTS, a.adhocContact) ?? (b(a.contactsMinorChanges) ? "minor" : "moderate"),
  };
}
