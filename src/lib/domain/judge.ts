// 入居判定エンジン（純粋関数）。
// 方針: AI は資料の読み取りだけを担当し、点数付けと ABCDE はこの決まったルールで行う。
// 同じ入力なら必ず同じ結果になり、判定が低い原因を項目単位で示せる。
// 家族の回答（期待値のずれ）は ABCDE に入れず、別枠で返す。

import { insistence } from "./insistence";
import { interviewChecklist, type Interview } from "./interview";
import { relationRisk } from "./relation";
import { DAILY_NURSING_CARE, hasNurseGapDays, MEDICAL_CARE, neededItems } from "./medical";
import {
  ACUTE_RISK_ITEMS,
  BEHAVIORS,
  CARE_LEVEL_LABELS,
  INDEPENDENCE_LABELS,
  INDEPENDENCE_POINTS,
  ADHOC_CONTACTS,
  REGULAR_CONTACTS,
  adhocContactRank,
  regularContactRank,
  contactsMinorChanges,
  hasNightNurse,
  hasRoutineReport,
  type Accept,
  type BehaviorId,
  MOBILITY_LABELS,
  offersEndOfLife,
  type Acceptance,
  type Category,
  type FacilitySettings,
  type Gap,
  type GapLevel,
  type GeneratedDocument,
  type Grade,
  type JudgmentResult,
  type JudgmentSnapshot,
  type PerceptionRow,
  type Reason,
  type ResidentProfile,
} from "./types";
import { answerLabel, otherId, type SurveyAnswers } from "./survey";
import type { TextFinding } from "./textRisk";

const MOBILITY_POINTS = {
  independent: 0,
  supervision: 2,
  partial: 4,
  full: 6,
  bedridden: 7,
} as const;

const cap10 = (n: number) => Math.min(10, n);

// ---------- 足切り ----------

/** 理由の文を、これまでと同じ言い方にしておく症状 */
const BEHAVIOR_TEXTS: Partial<Record<BehaviorId, { name: string; ko: string; action: string; what: string }>> = {
  wandering: {
    name: "徘徊",
    ko: "徘徊への対応が難しい",
    action: "見守りや離設を防ぐ体制で対応できるか検討する",
    what: "見守りや離設を防ぐ体制",
  },
  aggression: {
    name: "暴言・威圧的な言動",
    ko: "暴言・威圧的な言動への対応が難しい",
    action: "言動が出る場面ときっかけを確認し、職員の負担と対応方法を検討する",
    what: "言動が出る場面ときっかけ、職員の対応方法",
  },
  violence: {
    name: "暴力",
    ko: "暴力への対応が難しい",
    action: "主治医と相談して対応方法を確認し、職員と他の入居者の安全も含めて受け入れられるか判断する",
    what: "主治医と相談した対応方法と、職員・他の入居者の安全",
  },
  sexualHarassment: {
    name: "セクハラ（性的な言動）",
    ko: "セクハラ（性的な言動）への対応が難しい",
    action: "同性介助など対応の方法を確認し、職員と他の入居者を守れるか判断する",
    what: "同性介助などの対応方法と、職員・他の入居者の安全",
  },
};

/**
 * 施設の受け入れ範囲と照らし合わせる。
 * 「受け入れない」に当てはまれば knockout（判定 D・E）、「検討」に当てはまれば review（判定は C まで）。
 */
export function knockouts(p: ResidentProfile, acc: Acceptance): Reason[] {
  const out: Reason[] = [];
  const add = (category: Category, text: string, action: string) => out.push({ category, impact: "knockout", text, action });
  const review = (category: Category, text: string, what: string) =>
    out.push({ category, impact: "review", text, action: `${what}を施設内で検討し、受け入れるかどうかを決める` });
  /** 受け入れない → knockout、検討 → review */
  const check = (a: Accept, category: Category, ko: [string, string], rv: [string, string]) => {
    if (a === "no") add(category, ...ko);
    else if (a === "review") review(category, ...rv);
  };

  for (const item of MEDICAL_CARE) {
    const need = p.medical[item.id];
    if (need === "none") continue;
    const cap = acc.medical[item.id];
    if (cap === "no") {
      add(
        "medical",
        `${item.label}に対応できない`,
        `${item.label}に対応できる体制（看護職員・協力医療機関・訪問看護）を用意できるか検討する`,
      );
    } else if (cap === "review") {
      review("medical", `${item.label}が必要（施設で「検討」にしている医療的ケア）`, `${item.label}に対応できる体制（看護職員・協力医療機関・訪問看護）`);
    } else if (need === "night" && cap === "day") {
      add(
        "medical",
        `夜間の${item.label}が必要だが、施設は夜間に対応できない`,
        `夜間の${item.label}に対応できる体制（夜間の看護職員の配置、研修を受けた介護職、訪問看護との連携）を用意できるか検討する`,
      );
    } else {
      const c = acc.capacity[item.id];
      if (c && c.limit > 0 && c.current >= c.limit) {
        add(
          "medical",
          `${item.label}の受け入れ枠がいっぱい（${c.current}/${c.limit}名）`,
          `${item.label}の受け入れ枠に空きが出る見込みを確認し、待機のご案内か、枠の見直しを検討する`,
        );
      }
    }
  }
  // 看護師が毎日はいない施設: 毎日の看護処置が必要なケアは、看護師のいない日の対応を検討する
  if (hasNurseGapDays(acc.nurseStaffing)) {
    const daily = MEDICAL_CARE.filter(
      (m) => p.medical[m.id] !== "none" && DAILY_NURSING_CARE.includes(m.id) && (acc.medical[m.id] === "both" || acc.medical[m.id] === "day"),
    ).map((m) => m.label);
    if (daily.length > 0) {
      review(
        "medical",
        `看護師がいない日（土日など）にも${daily.join("・")}が必要`,
        `看護師がいない日の${daily.join("・")}の対応（訪問看護・研修を受けた介護職など）`,
      );
    }
  }
  const care = CARE_LEVEL_LABELS[p.careLevel];
  check(
    acc.careLevels[p.careLevel] ?? "yes",
    "physical",
    [`要介護度（${care}）が受け入れ範囲外`, "必要な介助量を面談で確認し、職員体制で対応できるか、受け入れ範囲を見直せるかを検討する"],
    [`要介護度（${care}）は、施設で「検討」にしている範囲`, "必要な介助量と職員体制"],
  );
  if (p.physical.mobility === "bedridden") {
    check(
      acc.acceptsBedridden,
      "physical",
      ["寝たきりの方の受け入れに対応していない", "体位変換・入浴などの介助体制と設備で対応できるか検討する"],
      ["寝たきり（施設で「検討」にしている状態）", "体位変換・入浴などの介助体制と設備"],
    );
  }
  const lv = INDEPENDENCE_LABELS[p.cognition.independence];
  check(
    acc.independenceLevels[p.cognition.independence] ?? "yes",
    "cognition",
    [`認知症高齢者の日常生活自立度（${lv}）が受け入れ範囲外`, "面談で症状と必要な対応を詳しく確認し、認知症ケアの体制で対応できるか検討する"],
    [`認知症高齢者の日常生活自立度（${lv}）は、施設で「検討」にしている範囲`, "認知症の症状と、認知症ケアの体制"],
  );
  for (const b of BEHAVIORS) {
    if (!p.cognition[b.id]) continue;
    const special = BEHAVIOR_TEXTS[b.id];
    check(
      acc.behaviors[b.id] ?? "yes",
      "cognition",
      [special?.ko ?? `${b.label}への対応が難しい`, special?.action ?? "症状が出る場面と今の対応方法を面談で確認し、職員の体制で対応できるか検討する"],
      [`${special?.name ?? b.label}がある（施設で「検討」にしている状態）`, special?.what ?? `${b.label}への対応方法と職員の体制`],
    );
  }
  return out;
}

/** 当てはまる急変・事故のリスク（short は理由の文に入れる短い言葉） */
export function acuteRisks(p: ResidentProfile) {
  return ACUTE_RISK_ITEMS.filter((r) => p.risk[r.id]).map((r) => ({ ...r, short: r.label.replace(/（.*）$/, "") }));
}

// ---------- 項目スコア ----------

export function categoryScores(p: ResidentProfile): Record<Category, number> {
  let medical = 0;
  let physicalRisk = 0;
  // 急変・事故のリスクは1項目1点（医療・身体のどちらかに入れる）
  for (const r of ACUTE_RISK_ITEMS) {
    if (!p.risk[r.id]) continue;
    if (r.category === "medical") medical += 1;
    else physicalRisk += 1;
  }
  for (const item of MEDICAL_CARE) {
    const need = p.medical[item.id];
    if (need !== "none") medical += item.points + (need === "night" ? 1 : 0);
  }

  const falls = p.physical.fallsLastYear;
  const physical =
    MOBILITY_POINTS[p.physical.mobility] +
    (falls >= 2 ? 4 : falls === 1 ? 2 : 0) +
    (p.careLevel >= 6 ? 1 : 0) +
    physicalRisk;

  const c = p.cognition;
  const cognition = INDEPENDENCE_POINTS[c.independence] + BEHAVIORS.reduce((sum, b) => sum + (c[b.id] ? b.points : 0), 0);

  return { medical: cap10(medical), physical: cap10(physical), cognition: cap10(cognition) };
}

export function hasFallRisk(p: ResidentProfile): boolean {
  return (
    p.physical.fallsLastYear >= 1 ||
    p.physical.mobility === "supervision" ||
    p.physical.mobility === "partial"
  );
}

function scoreReasons(p: ResidentProfile, scores: Record<Category, number>): Reason[] {
  const out: Reason[] = [];
  const impactOf = (s: number): Reason["impact"] => (s >= 6 ? "high" : "medium");

  if (scores.medical >= 3) {
    const items = neededItems(p.medical).map((m) => (m.night ? `${m.label}（夜間も）` : m.label));
    out.push({
      category: "medical",
      impact: impactOf(scores.medical),
      text: `医療的ケアの必要度が高い（${items.join("、")}）`,
      action: "必要な処置の内容と回数を確認し、看護職員の配置（とくに夜間）で対応できるかを確かめる",
    });
  }
  if (scores.physical >= 3) {
    const items = [`移動：${MOBILITY_LABELS[p.physical.mobility]}`];
    if (p.physical.fallsLastYear > 0) items.push(`直近1年の転倒 ${p.physical.fallsLastYear}回`);
    if (p.careLevel >= 6) items.push(CARE_LEVEL_LABELS[p.careLevel]);
    out.push({
      category: "physical",
      impact: impactOf(scores.physical),
      text: `身体介助・転倒の負担が大きい（${items.join("、")}）`,
      action: "介助の方法と見守りの体制を決め、転倒のリスクをご家族に説明する",
    });
  }
  if (scores.cognition >= 3) {
    const c = p.cognition;
    const items: string[] = [];
    if (c.independence > 0) items.push(`認知症の日常生活自立度：${INDEPENDENCE_LABELS[c.independence]}`);
    for (const b of BEHAVIORS) if (c[b.id]) items.push(b.label);
    out.push({
      category: "cognition",
      impact: impactOf(scores.cognition),
      text: `認知・行動面の対応が必要（${items.join("、")}）`,
      action: "症状が出やすい時間帯ときっかけを面談で確認し、ケアの方法を職員で共有する",
    });
  }
  return out;
}

export function riskScore(scores: Record<Category, number>, s: FacilitySettings): number {
  const w = s.weights;
  const total = w.medical + w.physical + w.cognition;
  if (total <= 0) return 0;
  const weighted = w.medical * scores.medical + w.physical * scores.physical + w.cognition * scores.cognition;
  return Math.round((weighted / (10 * total)) * 100);
}

export function gradeFromScore(score: number, s: FacilitySettings): Grade {
  const t = s.thresholds;
  if (score < t.a) return "A";
  if (score < t.b) return "B";
  if (score < t.c) return "C";
  return "D";
}

// ---------- 期待値のずれ ----------

/** 本人の状態の重さ。ずれは「重さ × 家族の考えとのギャップ」で大きくなる。 */
export function severityFactor(p: ResidentProfile, scores: Record<Category, number>): number {
  if (scores.medical >= 6 || p.careLevel >= 6 || p.cognition.independence >= 5) return 2;
  if (scores.medical >= 3 || p.careLevel >= 5 || p.cognition.independence >= 3) return 1.5;
  return 1;
}

function levelOf(m: number): GapLevel {
  if (m >= 4) return "大";
  if (m >= 2) return "中";
  return "小";
}

const asList = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);
const asText = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export function expectationGaps(
  p: ResidentProfile,
  acc: Acceptance,
  answers: SurveyAnswers,
  scores: Record<Category, number>,
): { gaps: Gap[]; wishes: string[] } {
  const sev = severityFactor(p, scores);
  const fall = hasFallRisk(p);
  const gaps: Gap[] = [];
  const wishes: string[] = [];
  const add = (questionId: string, magnitude: number, explain: string, kind?: Gap["kind"]) => {
    const m = Math.round(magnitude * 10) / 10;
    gaps.push({ questionId, magnitude: m, level: levelOf(m), explain, ...(kind ? { kind } : {}) });
  };

  currentSurveyGaps(p, acc, answers, sev, fall, add, wishes);
  v2SurveyGaps(p, acc, answers, sev, fall, add, wishes);

  const q1 = asList(answers.q1_expectation);
  if (q1.includes("medical") && !hasNightNurse(acc)) {
    add(
      "q1_expectation",
      2 * sev,
      "医療的なケアへの期待が高い。夜間は看護師が常駐していないことなど、対応できる範囲を入居前に説明する",
    );
  }
  if (q1.includes("safety") && fall) {
    add("q1_expectation", 1.5 * sev, "安全・見守りへの期待が高い。転倒を完全には防げないことを入居前に説明する");
  }

  if (answers.q2_habits === "keep") {
    const detail = asText(answers.q2_detail).trim();
    add(
      "q2_habits",
      1.5,
      `これまでの習慣を続けたい希望がある${detail ? `（${detail.slice(0, 80)}）` : ""}。施設で対応できない習慣を入居前に説明する`,
    );
  }

  if (answers.q3_falls === "noInjury") {
    add(
      "q3_falls",
      2 * sev * (fall ? 1.5 : 1),
      "ケガを防いでほしいという期待が強い。転倒リスクと見守り体制を説明し、転倒リスク説明・同意書で合意しておく",
    );
  }

  const q4 = asList(answers.q4_contact);
  if (q4.includes("everyChange") && !contactsMinorChanges(acc)) {
    add("q4_contact", 1.5, "小さな変化でも連絡がほしい希望がある。どんなときに連絡するか、施設の連絡体制を入居前にすり合わせる");
  }
  if (q4.includes("monthly") && !hasRoutineReport(acc)) {
    add("q4_contact", 1.5, "定期報告を希望している。施設では定期報告をしていないため、連絡の方法を入居前にすり合わせる");
  }
  if (q4.length > 0) {
    wishes.push(`連絡の希望：${q4.map((v) => answerLabel("q4_contact", v)).join("、")}`);
  }

  switch (answers.q5_endOfLife) {
    case "allTreatment":
      add(
        "q5_endOfLife",
        1.5 * sev,
        "できる医療処置はすべて望んでいる。本人の状態と施設の医療体制を踏まえ、終末期の方針と、対応できないときの流れ（入院・転居）を入居前に話し合う",
      );
      break;
    case "natural":
      if (!offersEndOfLife(acc)) {
        add("q5_endOfLife", 2 * sev, "自然な看取りを望んでいるが、施設は看取りに対応していない。最期の過ごし方の方針を入居前に説明する");
      }
      break;
    case "undecided":
      add("q5_endOfLife", 1 * sev, "終末期の方針はまだ決まっていない。施設の看取りの方針を説明し、一緒に考える場を設ける");
      break;
  }

  if (answers.q6_emergency === "contactFirst" && !hasNightNurse(acc)) {
    add(
      "q6_emergency",
      2 * sev,
      "急変時はまず家族に連絡してほしい希望がある。夜間は看護師が不在のため、救急搬送を先に行う場合があることを入居前に確認する",
    );
  } else if (answers.q6_emergency === "discuss") {
    add("q6_emergency", 1 * sev, "急変時の対応を事前に話し合いたい希望がある。入居前に対応手順を一緒に確認する");
  }

  if (answers.q7_differentCare === "familyFirst") {
    add("q7_differentCare", 2, "家族の希望を優先してほしい考えがある。ケアの方針を誰がどう決めるか、意見が違うときの進め方を入居前に確認する");
  } else if (answers.q7_differentCare === "explain") {
    wishes.push("ケアの提案は、理由を十分に説明してから決めてほしい");
  }

  gaps.sort((a, b) => b.magnitude - a.magnitude);
  return { gaps, wishes };
}

// ---------- 現在のアンケート（f_ で始まる設問） ----------

/** ご家族が答えた状態を、資料の状態と同じものさし（数字が大きいほど重い）に直す */
const FAMILY_MOBILITY: Record<string, number> = { walk: 0, cane: 1, wheelchairSelf: 2, wheelchairAssist: 3, bedridden: 4 };
const PROFILE_MOBILITY: Record<ResidentProfile["physical"]["mobility"], number> = {
  independent: 0,
  supervision: 1,
  partial: 2,
  full: 3,
  bedridden: 4,
};
const FAMILY_COGNITION: Record<string, number> = { clear: 0, forgetful: 1, sometimes: 2, hard: 3 };
/** 自立度（0〜7）をご家族の答えのものさし（0〜3）に直す */
const PROFILE_COGNITION = [0, 1, 1, 2, 2, 3, 3, 3];
const FAMILY_EATING: Record<string, number> = { self: 0, watch: 1, assist: 2, tube: 3 };
const FAMILY_TOILET: Record<string, number> = { toilet: 0, pants: 1, diaper: 2, catheter: 3 };

type AddGap = (questionId: string, magnitude: number, explain: string, kind?: Gap["kind"]) => void;

function currentSurveyGaps(
  p: ResidentProfile,
  acc: Acceptance,
  answers: SurveyAnswers,
  sev: number,
  fall: boolean,
  add: AddGap,
  wishes: string[],
) {
  const label = (id: string) => answerLabel(id, asText(answers[id]));

  // ご家族の認識と資料の差。ご家族が「もっとできる」と思っているほど大きく見る。
  // 入居後に「うちの親はもっとできるはず」という期待とのすれ違いになりやすいため。
  const perception = (id: string, family: number | undefined, actual: number, actualText: string, what: string) => {
    if (family === undefined || family >= actual) return;
    const diff = actual - family;
    add(
      id,
      diff * 2,
      `ご家族は${what}を「${label(id)}」と考えているが、資料では「${actualText}」。今の状態を資料と面談の内容をもとに丁寧に説明し、見学や面談で実際の様子を一緒に確認する`,
      "perception",
    );
  };
  const fc = answers.f_careLevel;
  if (typeof fc === "string" && /^[1-7]$/.test(fc)) {
    perception("f_careLevel", Number(fc), p.careLevel, CARE_LEVEL_LABELS[p.careLevel], "要介護度");
  }
  perception(
    "f_mobility",
    FAMILY_MOBILITY[asText(answers.f_mobility)],
    PROFILE_MOBILITY[p.physical.mobility],
    MOBILITY_LABELS[p.physical.mobility],
    "移動",
  );
  perception(
    "f_cognition",
    FAMILY_COGNITION[asText(answers.f_cognition)],
    PROFILE_COGNITION[p.cognition.independence],
    `認知症の日常生活自立度：${INDEPENDENCE_LABELS[p.cognition.independence]}`,
    "もの忘れや会話の様子",
  );
  const tube = (["tubeGastric", "tubeEnteric", "tubeNasal", "ivh"] as const).some((id) => p.medical[id] !== "none");
  if (tube) perception("f_eating", FAMILY_EATING[asText(answers.f_eating)], 3, "経管栄養など", "食事");
  if (p.medical.urinaryCatheter !== "none") {
    perception("f_toilet", FAMILY_TOILET[asText(answers.f_toilet)], 3, "尿道留置カテーテル（バルーン）", "排泄");
  } else if (p.physical.mobility === "bedridden" || p.physical.mobility === "full") {
    perception("f_toilet", FAMILY_TOILET[asText(answers.f_toilet)], 2, `移動：${MOBILITY_LABELS[p.physical.mobility]}`, "排泄");
  }

  // 報告の頻度
  switch (answers.f_reportFrequency) {
    case "daily":
      add(
        "f_reportFrequency",
        contactsMinorChanges(acc) ? 2 : 3,
        "毎日の様子を細かく知りたい希望がある。職員の負担が大きく、連絡の漏れが不満につながりやすいため、連絡する場面と方法（面会・電話・連絡帳）を入居前に取り決める",
      );
      break;
    case "weekly":
      if (!contactsMinorChanges(acc)) {
        add("f_reportFrequency", 1.5, "毎週の報告を希望している。施設の連絡体制で対応できる範囲を入居前にすり合わせる");
      }
      break;
    case "monthly":
      if (!hasRoutineReport(acc)) {
        add("f_reportFrequency", 1.5, "月1回の定期報告を希望しているが、施設では定期報告をしていない。連絡の方法を入居前にすり合わせる");
      }
      break;
  }

  // 一番大切にしてほしいこと
  if (answers.f_priority === "absoluteSafety") {
    add(
      "f_priority",
      fall ? 4 : 3,
      "事故が「絶対に」起きないことを一番に望んでいる。転倒などを完全には防げないことを入居前に説明し、転倒リスク説明・同意書（念書）で合意しておく",
    );
  } else if (answers.f_priority === "medical" && !hasNightNurse(acc)) {
    add("f_priority", 2 * sev, "医療体制の充実を一番に望んでいる。夜間は看護師が常駐していないことなど、対応できる範囲を入居前に説明する");
  }

  // 看取り
  if (answers.f_endOfLife === "prolong") {
    add(
      "f_endOfLife",
      1.5 * sev,
      "延命治療を希望している。施設の医療体制で対応できない処置が必要になったときの流れ（入院・転居）を入居前に話し合う",
    );
  } else if (answers.f_endOfLife === "natural" && !offersEndOfLife(acc)) {
    add("f_endOfLife", 2 * sev, "施設での自然な看取りを望んでいるが、施設は看取りに対応していない。最期の過ごし方の方針を入居前に説明する");
  } else if (answers.f_endOfLife === "undecided") {
    add("f_endOfLife", 1 * sev, "看取りの方針はまだ決まっていない。施設の看取りの方針を説明し、一緒に考える場を設ける");
  }

  // 記録として残すこと（ずれではないもの）
  if (asText(answers.f_applicantName).trim()) {
    wishes.push(`お申込み：${asText(answers.f_applicantName).trim()}（${label("f_relation")}）・連絡先：${asText(answers.f_contact).trim()}`);
  }
  if (answers.f_otherFamily) wishes.push(`ほかのご家族：${label("f_otherFamily")}`);
  if (answers.f_caregiver) wishes.push(`これまでの介護：${label("f_caregiver")}`);
  if (answers.f_reportFrequency) wishes.push(`報告の希望：${label("f_reportFrequency")}`);
  for (const [id, title] of [
    ["f_reason", "入居を考えた理由"],
    ["f_requests", "ご要望"],
  ] as const) {
    const t = asText(answers[id]).trim();
    if (t) wishes.push(`${title}：${t.slice(0, 200)}`);
  }
}

// ---------- V2 アンケート（v_ で始まる設問） ----------

const V2_FAMILY_MOBILITY: Record<string, number> = { walk: 0, unsteady: 1, aid: 1, escort: 1, wheelchair: 2, bed: 4 };
const V2_FAMILY_EATING: Record<string, number> = { normal: 0, choke: 1, texture: 1, appetite: 1, assist: 2, tube: 3 };
const V2_FAMILY_TOILET: Record<string, number> = { independent: 0, partialAssist: 1, nightPads: 1, diaper: 2, confusion: 2, catheter: 3 };
const V2_FAMILY_COGNITION: Record<string, number> = { clear: 0, repeats: 1, disoriented: 2, emotional: 2, hard: 3, noComm: 3 };
/** 問9 の選択肢と、状態の確認（2）の症状の対応 */
export const V2_BEHAVIOR_MAP: Record<string, BehaviorId> = {
  night: "nightDisturbance",
  irritable: "aggression",
  refuse: "careRefusal",
  goHome: "wandering",
  stolen: "delusion",
  dangerous: "dangerousBehavior",
};
/** 連絡の希望を、施設の連絡体制と同じものさし（数字が大きいほど細かい）に直す */
const V2_REGULAR_RANK: Record<string, number> = { none: 0, monthly: 1, biweekly: 1.5, weekly: 2, twiceWeekly: 3, daily: 4 };
const V2_ADHOC_RANK: Record<string, number> = { emergency: 0, special: 0, small: 1.5, diary: 3, anytime: 3 };

/** 連絡体制のずれ（ご家族の希望 − 施設の体制）。2段階以上なら「大」 */
export function contactGaps(acc: Acceptance, answers: SurveyAnswers): { regular: number; adhoc: number } {
  const r = V2_REGULAR_RANK[asText(answers.v_regularContact)];
  const a = V2_ADHOC_RANK[asText(answers.v_adhocContact)];
  return {
    regular: r === undefined ? 0 : r - regularContactRank(acc.regularContact),
    adhoc: a === undefined ? 0 : a - adhocContactRank(acc.adhocContact),
  };
}

function v2SurveyGaps(
  p: ResidentProfile,
  acc: Acceptance,
  answers: SurveyAnswers,
  sev: number,
  fall: boolean,
  add: AddGap,
  wishes: string[],
) {
  if (!Object.keys(answers).some((k) => k.startsWith("v_"))) return;
  const label = (id: string) => {
    const v = asText(answers[id]);
    return v === "other" ? `その他：${asText(answers[otherId(id)]).trim()}` : answerLabel(id, v);
  };
  // 半年に1回以下しか会えていないご家族は、昔の元気な姿で認識が止まっていることがある
  const rarely = ["rarely", "restricted"].includes(asText(answers.v_visitFrequency));
  const note = rarely ? "（ご本人と会う機会が少なく、以前の元気な姿で考えている可能性がある）" : "";
  const perception = (id: string, family: number | undefined, actual: number, actualText: string, what: string) => {
    if (family === undefined || family >= actual) return;
    const diff = (actual - family) * (rarely ? 1.5 : 1);
    add(
      id,
      diff * 2,
      `ご家族は${what}を「${label(id)}」と考えているが、資料では「${actualText}」${note}。今の状態を資料と面談の内容をもとに丁寧に説明し、見学や面談で実際の様子を一緒に確認する`,
      "perception",
    );
  };

  // 問4〜9: ご本人の状態の認識
  const fc = asText(answers.v_careLevel);
  if (/^[3-7]$/.test(fc)) perception("v_careLevel", Number(fc), p.careLevel, CARE_LEVEL_LABELS[p.careLevel], "要介護度");
  else if (fc === "support") perception("v_careLevel", 2, p.careLevel, CARE_LEVEL_LABELS[p.careLevel], "要介護度");

  perception("v_mobility", V2_FAMILY_MOBILITY[asText(answers.v_mobility)], PROFILE_MOBILITY[p.physical.mobility], MOBILITY_LABELS[p.physical.mobility], "移動");
  if (answers.v_mobility === "walk" && p.physical.fallsLastYear >= 1) {
    add(
      "v_mobility",
      3 * (rarely ? 1.5 : 1),
      `ご家族は「転倒の心配はほぼない」と考えているが、資料では直近1年に${p.physical.fallsLastYear}回の転倒がある${note}。転倒のリスクを説明し、転倒リスク説明・同意書で合意しておく`,
      "perception",
    );
  }

  const tube = (["tubeGastric", "tubeEnteric", "tubeNasal", "ivh"] as const).some((id) => p.medical[id] !== "none");
  if (tube) perception("v_eating", V2_FAMILY_EATING[asText(answers.v_eating)], 3, "経管栄養など", "食事");
  else if (p.risk.aspiration && answers.v_eating === "normal") {
    add(
      "v_eating",
      3 * (rarely ? 1.5 : 1),
      `ご家族は食事を「普通に一人で食べられる」と考えているが、資料では誤嚥・むせ込みがある${note}。誤嚥性肺炎や窒息のリスクと、食事の見守り・食形態の調整について入居前に説明する`,
      "perception",
    );
  }

  if (p.medical.urinaryCatheter !== "none" || p.medical.stoma !== "none") {
    perception("v_toilet", V2_FAMILY_TOILET[asText(answers.v_toilet)], 3, "カテーテル・ストーマ", "排泄");
  } else if (p.physical.mobility === "bedridden" || p.physical.mobility === "full") {
    perception("v_toilet", V2_FAMILY_TOILET[asText(answers.v_toilet)], 2, `移動：${MOBILITY_LABELS[p.physical.mobility]}`, "排泄");
  }

  perception(
    "v_cognition",
    V2_FAMILY_COGNITION[asText(answers.v_cognition)],
    PROFILE_COGNITION[p.cognition.independence],
    `認知症の日常生活自立度：${INDEPENDENCE_LABELS[p.cognition.independence]}`,
    "もの忘れや意思疎通の様子",
  );

  // 問9: 気になる行動（資料・面談で分かっている症状を、ご家族が挙げていないか）
  const chosen = asList(answers.v_behaviors);
  if (chosen.length > 0) {
    const known = BEHAVIORS.filter((b) => p.cognition[b.id]);
    const mentioned = new Set(chosen.map((v) => V2_BEHAVIOR_MAP[v]).filter(Boolean));
    const missing = known.filter((b) => !mentioned.has(b.id)).map((b) => b.label);
    if (chosen.includes("calm") && known.length > 0) {
      add(
        "v_behaviors",
        4 * (rarely ? 1.5 : 1),
        `ご家族は「特に気になる行動はなく穏やか」と答えているが、資料・面談では${known.map((b) => b.label).join("・")}がある${note}。症状を把握していないか、伝えにくいと感じている可能性があるため、入居前に具体的な場面を確認して共有する`,
        "perception",
      );
    } else if (missing.length > 0) {
      add(
        "v_behaviors",
        2,
        `ご家族は${missing.join("・")}を挙げていないが、資料・面談では見られる。症状が出る場面と施設での対応を入居前に共有する`,
        "perception",
      );
    }
    const extra = chosen.filter((v) => V2_BEHAVIOR_MAP[v] && !p.cognition[V2_BEHAVIOR_MAP[v]]).map((v) => answerLabel("v_behaviors", v));
    if (extra.length > 0) wishes.push(`ご家族が挙げた、資料にない症状：${extra.join("、")}（状態の確認に入れるか確認する）`);
  }

  // 問12: ご本人の気持ち
  if (answers.v_selfConsent === "refusing") {
    add("v_selfConsent", 3, "ご本人はまだ入居に納得していない。入居直後の帰宅願望・不穏に備え、見学や体験入居、入居後の面会の予定をご家族と決めておく");
  } else if (answers.v_selfConsent === "notTold") {
    add("v_selfConsent", 2, "ご本人にはまだ入居のことを伝えていない。入居までにご家族から説明してもらい、納得の様子を確認してから入居日を決める");
  }

  // 問15・16: 連絡体制のずれ
  const c = contactGaps(acc, answers);
  const facilityRegular = REGULAR_CONTACTS.find((x) => x.value === acc.regularContact)!.short;
  const facilityAdhoc = ADHOC_CONTACTS.find((x) => x.value === acc.adhocContact)!.short;
  if (c.regular > 0) {
    add(
      "v_regularContact",
      c.regular >= 2 ? 4 : c.regular >= 1 ? 2 : 1,
      `定期連絡を「${label("v_regularContact")}」希望しているが、施設の体制は「${facilityRegular}」。連絡の頻度と方法（電話・面会・連絡帳）を入居前に取り決め、書面に残す`,
    );
  }
  if (c.adhoc > 0) {
    add(
      "v_adhocContact",
      c.adhoc >= 2 ? 4 : c.adhoc >= 1 ? 2 : 1,
      `随時の連絡を「${label("v_adhocContact")}」と希望しているが、施設の体制は「${facilityAdhoc}」。どんな変化のときに・どの時間帯に連絡するかを入居前に取り決め、書面に残す`,
    );
  }

  // 問17: 安全管理と生活のバランス
  if (answers.v_safetyBalance === "prevention") {
    add(
      "v_safetyBalance",
      fall ? 4 : 3,
      "事故が起きないよう「徹底した見守り」を求めている。転倒などを完全には防げないことを入居前に説明し、転倒リスク説明・同意書で合意しておく",
    );
  } else if (answers.v_safetyBalance === "investigate") {
    add("v_safetyBalance", 2, "事故のときは原因究明と再発防止策の報告を必ず求めている。事故の報告の範囲と方法を入居前に説明する");
  } else if (answers.v_safetyBalance === "safety" && fall) {
    add("v_safetyBalance", 1.5, "安全を重視してほしい希望がある。転倒を完全には防げないことと、見守りの体制を入居前に説明する");
  }

  // 問18: ご家族の関わり方
  if (answers.v_familyRole === "facility" || answers.v_familyRole === "delegateAll") {
    add(
      "v_familyRole",
      2,
      "通院の付き添いや買い物なども施設に任せたい希望がある。施設で対応できる範囲と、有料サポート・費用を入居前に説明し、ご家族にお願いすることを書面で合意する",
    );
  }

  // 問19: 看取り・急変時の医療
  switch (answers.v_endOfLife) {
    case "naturalHere":
    case "hereButHospital":
      if (!offersEndOfLife(acc)) {
        add("v_endOfLife", 2 * sev, "施設での看取りを望んでいるが、施設は看取りに対応していない。最期の過ごし方の方針を入居前に説明する");
      }
      break;
    case "prolong":
      add(
        "v_endOfLife",
        1.5 * sev,
        "延命治療を希望している。施設の医療体制で対応できない処置が必要になったときの流れ（入院・転居）を入居前に話し合う",
      );
      break;
    case "familySplit":
      add(
        "v_endOfLife",
        2 * sev,
        "ご本人の意向がわからず、親族の間でも意見がまとまっていない。急変時に揉めやすいため、入居前にキーパーソンと方針を決め、確認書に残す",
      );
      break;
    case "undecided":
      add("v_endOfLife", 1 * sev, "看取りの方針はまだ決まっていない。施設の看取りの方針を説明し、一緒に考える場を設ける");
      break;
  }

  // 記録として残すこと
  const name = asText(answers.v_applicantName).trim();
  if (name) wishes.push(`お申込み：${name}（${label("v_relation")}）・連絡先：${asText(answers.v_contact).trim()}`);
  if (answers.v_visitFrequency) wishes.push(`ご本人と会う頻度：${label("v_visitFrequency")}`);
  if (answers.v_familyConsult) wishes.push(`ご親族との相談：${label("v_familyConsult")}`);
  if (answers.v_caregiver) wishes.push(`これまでの介護：${label("v_caregiver")}`);
  const reasons = asList(answers.v_reasons).map((v) => (v === "other" ? `その他：${asText(answers[otherId("v_reasons")]).trim()}` : answerLabel("v_reasons", v)));
  if (reasons.length) wishes.push(`入居のきっかけ：${reasons.join("、")}`);
  if (answers.v_regularContact) wishes.push(`定期連絡の希望：${label("v_regularContact")}`);
  if (answers.v_adhocContact) wishes.push(`随時連絡の希望：${label("v_adhocContact")}`);
  if (answers.v_familyRole) wishes.push(`ご家族の関わり方：${label("v_familyRole")}`);
  for (const [id, title] of [
    ["v_personality", "ご本人の性格・こだわり"],
    ["v_pastServices", "これまでの病院・施設の対応"],
    ["v_concerns", "心配なこと・ご要望"],
  ] as const) {
    const t = asText(answers[id]).trim();
    if (t) wishes.push(`${title}：${t.slice(0, 300)}`);
  }
}

// ---------- レポート用のまとめ ----------

/** 判定したときの状態のまとめと、ご家族の認識と資料の比較（V2 アンケートの回答があれば） */
export function judgmentSnapshot(p: ResidentProfile, answers: SurveyAnswers | null): JudgmentSnapshot {
  const needs = neededItems(p.medical).map((m) => (m.night ? `${m.label}（夜間も）` : m.label));
  const behaviors = BEHAVIORS.filter((b) => p.cognition[b.id]).map((b) => b.label);
  const risks = acuteRisks(p).map((r) => r.short);
  const facts = [
    { label: "年齢", value: p.age === null ? "不明" : `${p.age}歳` },
    { label: "要介護度", value: CARE_LEVEL_LABELS[p.careLevel] },
    { label: "認知症の日常生活自立度", value: INDEPENDENCE_LABELS[p.cognition.independence] },
    { label: "移動", value: `${MOBILITY_LABELS[p.physical.mobility]}（直近1年の転倒 ${p.physical.fallsLastYear}回）` },
    { label: "医療的ケア", value: needs.length ? needs.join("、") : "なし" },
    { label: "認知・行動の症状", value: behaviors.length ? behaviors.join("、") : "なし" },
    { label: "急変・事故のリスク", value: risks.length ? risks.join("、") : "なし" },
  ];

  const perception: PerceptionRow[] = [];
  if (answers && Object.keys(answers).some((k) => k.startsWith("v_"))) {
    const label = (id: string) => answerLabel(id, asText(answers[id])).replace(/（.*?）/g, "");
    const row = (item: string, id: string, family: number | undefined, actualLevel: number, actual: string, max: number, ends: [string, string]) => {
      if (family === undefined) return;
      perception.push({ item, family: label(id), familyLevel: family, actual, actualLevel, max, ends });
    };
    const fc = asText(answers.v_careLevel);
    const famCare = /^[3-7]$/.test(fc) ? Number(fc) : fc === "support" ? 2 : undefined;
    row("要介護度", "v_careLevel", famCare, p.careLevel, CARE_LEVEL_LABELS[p.careLevel], 7, ["自立", "要介護5"]);
    row("移動", "v_mobility", V2_FAMILY_MOBILITY[asText(answers.v_mobility)], PROFILE_MOBILITY[p.physical.mobility], MOBILITY_LABELS[p.physical.mobility], 4, ["自立", "寝たきり"]);
    const tube = (["tubeGastric", "tubeEnteric", "tubeNasal", "ivh"] as const).some((id) => p.medical[id] !== "none");
    row("食事", "v_eating", V2_FAMILY_EATING[asText(answers.v_eating)], tube ? 3 : p.risk.aspiration ? 1 : 0, tube ? "経管栄養など" : p.risk.aspiration ? "誤嚥・むせ込みあり" : "資料に記載なし", 3, ["自分で", "口以外から"]);
    const toiletActual =
      p.medical.urinaryCatheter !== "none" || p.medical.stoma !== "none"
        ? 3
        : p.physical.mobility === "bedridden" || p.physical.mobility === "full"
          ? 2
          : p.physical.mobility === "partial"
            ? 1
            : 0;
    row("排泄", "v_toilet", V2_FAMILY_TOILET[asText(answers.v_toilet)], toiletActual, ["自立の目安", "一部介助の目安", "おむつ・全介助の目安", "カテーテル・ストーマ"][toiletActual], 3, ["自分で", "管・おむつ"]);
    row(
      "もの忘れ",
      "v_cognition",
      V2_FAMILY_COGNITION[asText(answers.v_cognition)],
      PROFILE_COGNITION[p.cognition.independence],
      `自立度 ${INDEPENDENCE_LABELS[p.cognition.independence]}`,
      3,
      ["しっかり", "意思疎通が難しい"],
    );
  }
  return { facts, perception };
}

export function filterGaps(gaps: Gap[], sensitivity: FacilitySettings["gapSensitivity"]): Gap[] {
  const allowed: GapLevel[] =
    sensitivity === "low" ? ["大"] : sensitivity === "normal" ? ["大", "中"] : ["大", "中", "小"];
  return gaps.filter((g) => allowed.includes(g.level));
}

// ---------- 同意書・特記事項（たたき台） ----------

const DRAFT_NOTE = "※ このひな形はたたき台です。実際の契約に使う前に、弁護士など専門家の確認を受けてください。";

function fallConsent(resident: string, facility: string): GeneratedDocument {
  return {
    kind: "fall-consent",
    title: "転倒リスクに関するご説明と同意書",
    body: [
      `${facility}（以下「施設」）は、${resident}様（以下「ご本人」）のご入居にあたり、転倒のリスクについて次のとおりご説明しました。`,
      "",
      "1. ご本人は、心身の状態から転倒のおそれがあります。",
      "2. 施設は見守りや環境整備など転倒防止に努めますが、加齢に伴う筋力の低下などにより、転倒を完全に防ぐことはできません。",
      "3. 施設は、ご本人の行動を過度に制限せず、ご本人らしい生活を尊重したケアを行います。",
      "4. 転倒が起きた場合は、速やかに必要な対応を行い、ご家族に連絡します。",
      "5. 本書は、上記のリスクと施設の対応方針について説明を受け、理解したことを確認するものです。施設の法的な責任を免除するものではありません。",
      "",
      "上記について説明を受け、理解しました。",
      "",
      "　　年　　月　　日",
      "ご本人　氏名：＿＿＿＿＿＿＿＿　　ご家族（代理人）　氏名：＿＿＿＿＿＿＿＿　続柄：＿＿＿＿",
      "説明者　氏名：＿＿＿＿＿＿＿＿",
      "",
      DRAFT_NOTE,
    ].join("\n"),
  };
}

function emergencyPolicy(resident: string, facility: string, acc: Acceptance): GeneratedDocument {
  return {
    kind: "emergency-policy",
    title: "急変時・終末期の対応方針についての確認書",
    body: [
      `${resident}様の急変時および終末期の対応について、${facility}とご家族で次の内容を確認しました。`,
      "",
      `1. 夜間の体制：${hasNightNurse(acc) ? "夜間も看護師が常駐しています。" : "夜間は看護師が常駐していないため、状況により救急搬送を優先し、その後ご家族に連絡する場合があります。"}`,
      `2. 看取り：${offersEndOfLife(acc) ? "施設は看取りに対応しています。具体的な方針は、主治医・ご家族と相談して決めます。" : "施設は看取りに対応していないため、終末期には医療機関などへの移行をご相談する場合があります。"}`,
      "3. 急変時の連絡先と連絡の順番：＿＿＿＿＿＿＿＿＿＿＿＿＿＿",
      "4. 延命処置についてのご希望（現時点）：＿＿＿＿＿＿＿＿＿＿＿＿＿＿",
      "5. 方針は、ご本人の状態の変化に応じて、いつでも見直すことができます。",
      "",
      "　　年　　月　　日　　ご家族　氏名：＿＿＿＿＿＿＿＿　　説明者　氏名：＿＿＿＿＿＿＿＿",
      "",
      DRAFT_NOTE,
    ].join("\n"),
  };
}

const CLAUSES: Record<string, string> = {
  q1_expectation: "施設が提供できる医療的ケア・見守りの範囲は、別紙「受け入れ体制のご説明」のとおりとし、範囲外のケアが必要になった場合は、ご家族と協議のうえ対応を決める。",
  q2_habits: "飲酒・嗜好品・入浴時間などの生活習慣は、集団生活のルールと安全の範囲内で、できる限り配慮する。対応できない習慣については入居前に説明した。",
  q3_falls: "転倒のリスクとその対応方針について、「転倒リスクに関するご説明と同意書」により説明し、ご家族の理解を得た。",
  q4_contact: "施設からご家族への連絡は、ケガ・体調の変化があったときを基本とし、それ以外の連絡の頻度と方法は入居時に取り決める。",
  q5_endOfLife: "終末期の対応方針は、「急変時・終末期の対応方針についての確認書」により確認し、状態の変化に応じて見直す。",
  q6_emergency: "急変時の対応手順と連絡の順番は、「急変時・終末期の対応方針についての確認書」のとおりとする。",
  f_reportFrequency: "施設からご家族への連絡は、ケガ・体調の変化があったときを基本とし、それ以外の連絡の頻度と方法は入居時に取り決める。",
  f_priority: "施設は事故の防止に努めるが、転倒などの事故を完全に防ぐことはできないことを説明し、「転倒リスクに関するご説明と同意書」によりご家族の理解を得た。",
  f_endOfLife: "終末期の対応方針は、「急変時・終末期の対応方針についての確認書」により確認し、状態の変化に応じて見直す。",
  f_careLevel: "入居時のご本人の状態は、診療情報提供書等の資料と面談で確認した内容を基準とし、ご家族に説明した。",
  v_regularContact: "施設からご家族への連絡は、入居時に取り決めた「連絡のルール」（連絡する場面・方法・頻度）のとおりとし、それ以外の連絡は施設の通常の体制で行う。",
  v_adhocContact: "施設からご家族への連絡は、入居時に取り決めた「連絡のルール」（連絡する場面・方法・頻度）のとおりとし、それ以外の連絡は施設の通常の体制で行う。",
  v_safetyBalance: "施設は事故の防止に努めるが、転倒などの事故を完全に防ぐことはできないことを説明し、「転倒リスクに関するご説明と同意書」によりご家族の理解を得た。事故が起きた場合の報告の範囲と方法は、入居時に説明したとおりとする。",
  v_endOfLife: "終末期・急変時の対応方針は、「急変時・終末期の対応方針についての確認書」により確認し、状態の変化に応じて見直す。",
  v_familyRole: "通院の付き添い・日用品の補充などご家族にお願いすること、および施設が有料で代行する範囲と費用は、入居時の取り決めのとおりとする。",
  q7_differentCare: "ケアの方針について施設とご家族の意見が異なる場合は、施設が理由を説明し、ご本人の意思と安全を踏まえて協議のうえ決める。",
};

function specialClauses(
  resident: string,
  facility: string,
  gaps: Gap[],
  fall: boolean,
  medicalScore: number,
  acc: Acceptance,
): GeneratedDocument | null {
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const g of gaps) {
    // 状態の受け止め方の差（要介護度・移動・食事など）は、1つの条項にまとめる
    const key = g.kind === "perception" ? "f_careLevel" : g.questionId;
    if (g.level === "小" || seen.has(key)) continue;
    seen.add(key);
    const c = CLAUSES[key];
    if (c && !lines.includes(c)) lines.push(c);
  }
  if (fall && !seen.has("q3_falls") && !seen.has("f_priority") && !seen.has("v_safetyBalance")) lines.push(CLAUSES.q3_falls);
  if (medicalScore >= 3 && !hasNightNurse(acc)) {
    lines.push("夜間は看護師が常駐していないため、夜間の急変時には救急搬送を優先する場合がある。");
  }
  if (lines.length === 0) return null;
  return {
    kind: "special-clauses",
    title: "契約書の特記事項（文案）",
    body: [
      `${resident}様の入居契約にあたり、${facility}とご家族は次の事項を確認した。`,
      "",
      ...lines.map((l, i) => `${i + 1}. ${l}`),
      "",
      DRAFT_NOTE,
    ].join("\n"),
  };
}

// ---------- 総合判定 ----------

export interface JudgeInput {
  residentName: string;
  profile: ResidentProfile;
  settings: FacilitySettings;
  answers: SurveyAnswers | null;
  /** 家族面談の記録（無ければ資料の内容だけで判定する） */
  interview?: Interview | null;
  /** 自由記述の AI 解析の所見（スタッフが外したものを除く） */
  textFindings?: TextFinding[];
  /** AI の読み取りで「面談で確認したい点」とされたこと（面談でご家族に確認することに入れる） */
  uncertain?: string[];
}

/** 面談で確認した BPSD（周辺症状）を、資料から読み取った状態に重ねる（どちらかで「あり」なら「あり」） */
export function withInterview(p: ResidentProfile, interview: Interview | null | undefined): ResidentProfile {
  if (!interview) return p;
  const cognition = { ...p.cognition };
  for (const id of interview.bpsd) cognition[id] = true;
  return { ...p, cognition };
}

export function judge({ residentName, profile: raw, settings, answers, interview, textFindings, uncertain }: JudgeInput): JudgmentResult {
  const acc = settings.acceptance;
  const profile = withInterview(raw, interview);
  const checked = knockouts(profile, acc);
  const ko = checked.filter((r) => r.impact === "knockout");
  const toReview = checked.filter((r) => r.impact === "review");
  const scores = categoryScores(profile);
  const score = riskScore(scores, settings);
  const fall = hasFallRisk(profile);

  const reasons: Reason[] = [...checked, ...scoreReasons(profile, scores)];
  let grade: Grade;
  if (ko.length >= 2) grade = "E";
  else if (ko.length === 1) grade = "D";
  else grade = gradeFromScore(score, settings);
  // 「検討」の項目に当てはまれば、点数がよくても C（要検討）にする
  if (toReview.length > 0 && (grade === "A" || grade === "B")) grade = "C";

  if (fall) {
    reasons.push({
      category: "physical",
      impact: "condition",
      text: "転倒リスクがある（転倒リスク説明・同意書での合意が前提）",
      action: "転倒リスク説明・同意書で、転倒を完全には防げないことをご家族と合意する",
    });
    if (grade === "A") grade = "B";
  }
  const risks = acuteRisks(profile);
  if (interview?.acuteRisk === "high" || risks.length > 0) {
    const what = [...(interview?.acuteRisk === "high" ? ["面談で確認：頻繁な転倒・誤嚥・発熱"] : []), ...risks.map((r) => r.short)];
    reasons.push({
      category: "medical",
      impact: "condition",
      text: `急変・事故のリスクがある（${what.join("、")}）`,
      action: "急変時の連絡の順番と、救急搬送をどう判断するかを入居前にご家族と決めておく",
    });
    if (grade === "A") grade = "B";
  }

  // B-3. ご本人の入居への納得度（入居直後の帰宅願望・不穏・早期退去につながりやすい）
  if (interview?.consent === "notAgreed") {
    reasons.push({
      category: "cognition",
      impact: "condition",
      text: "ご本人が入居に納得していない（入居直後の帰宅願望・不穏・早期退去につながりやすい）",
      action: "入居前にご本人へ説明し、見学や体験入居で不安を和らげる。入居直後は見守りを厚くし、ご家族と面会の予定を決めておく",
    });
    if (grade === "A") grade = "B";
  } else if (interview?.consent === "willExplain") {
    reasons.push({
      category: "cognition",
      impact: "condition",
      text: "ご本人にはまだ入居のことを伝えていない",
      action: "入居までにご家族からご本人へ説明してもらい、納得の様子を確認してから入居日を決める",
    });
  }

  const { gaps: allGaps, wishes } = answers
    ? expectationGaps(profile, acc, answers, scores)
    : { gaps: [], wishes: [] };
  const gaps = filterGaps(allGaps, settings.gapSensitivity);

  // 連絡体制の大きなずれ（2段階以上）: 連絡の取り決めを条件にする
  if (answers) {
    const c = contactGaps(acc, answers);
    if (c.regular >= 2 || c.adhoc >= 2) {
      reasons.push({
        category: "physical",
        impact: "condition",
        text: "ご家族の連絡の希望が、施設の連絡体制と大きく違う（連絡の取り決めが前提）",
        action: "どんなときに・どの方法で・どのくらいの頻度で連絡するか（連絡のルール）を文書で取り決め、ご家族の署名をもらう",
      });
      if (grade === "A") grade = "B";
    }
    // 問12: ご本人が納得していない（面談の B-3 で同じことを記録していなければ）
    if (answers.v_selfConsent === "refusing" && interview?.consent !== "notAgreed") {
      reasons.push({
        category: "cognition",
        impact: "condition",
        text: "ご家族の回答では、ご本人がまだ入居に納得していない（入居直後の帰宅願望・不穏につながりやすい）",
        action: "入居前にご本人へ説明し、見学や体験入居で不安を和らげる。入居直後は見守りを厚くし、ご家族と面会の予定を決めておく",
      });
      if (grade === "A") grade = "B";
    }
  }

  const insist = insistence(answers, interview);

  const documents: GeneratedDocument[] = [];
  if (grade !== "D" && grade !== "E") {
    const facility = settings.facilityName || "施設";
    const resident = residentName || "ご本人";
    if (
      fall ||
      answers?.q3_falls === "noInjury" ||
      answers?.f_priority === "absoluteSafety" ||
      answers?.v_safetyBalance === "prevention" ||
      answers?.v_safetyBalance === "investigate"
    ) {
      documents.push(fallConsent(resident, facility));
    }
    const eolGap = allGaps.some((g) => ["q5_endOfLife", "f_endOfLife", "q6_emergency", "v_endOfLife"].includes(g.questionId));
    if (eolGap || answers?.q6_emergency || (answers?.v_endOfLife && answers.v_endOfLife !== "naturalHere") || risks.length > 0 || interview?.acuteRisk === "high") documents.push(emergencyPolicy(resident, facility, acc));
    const clauses = specialClauses(resident, facility, allGaps, fall, scores.medical, acc);
    if (clauses) documents.push(clauses);
  }

  return {
    grade,
    riskScore: score,
    categoryScores: scores,
    reasons,
    gaps,
    wishes,
    documents,
    surveyAnswered: answers !== null,
    insistence: insist,
    relation: relationRisk({
      interview,
      answers,
      profile,
      gaps: allGaps,
      contact: answers ? contactGaps(acc, answers) : undefined,
      textFindings,
      insistence: insist,
      insistenceWeight: settings.insistenceWeight ?? "low",
    }),
    snapshot: {
      ...judgmentSnapshot(profile, answers),
      // 面談の画面と同じもの（資料の状態と AI の「確認したい点」から作る）を、判定の記録にも残す
      checklist: interviewChecklist(raw, uncertain ?? []),
      ...(interview?.recordedAt ? { interviewedAt: interview.recordedAt } : {}),
    },
  };
}
