// 判定2: カスハラ発生予測スコア（0〜100）。
// 面談でスタッフが記録したご家族の言動（A 項目）、アンケートの回答と自由記述、
// ご家族の認識と資料のギャップから計算する。入居判定の A〜E とは別枠で出し、
// 点数の内訳（どの記録から何点か）を必ず一緒に示す。
import { INSISTENCE_LABELS, INSISTENCE_POINTS, insistenceText, type Insistence, type InsistenceWeight } from "./insistence";
import { DEMAND_LEVELS, FAMILY_RELATIONS, LEAVE_REASONS, scoredTotal, type Interview, type ScoredOption } from "./interview";
import type { SurveyAnswers } from "./survey";
import { findingLabel, findingPoints, type TextFinding } from "./textRisk";
import { ACUTE_RISK_ITEMS, type Gap, type ResidentProfile } from "./types";

export type RelationSignal = "safe" | "caution" | "danger";

export const SIGNAL_LABELS: Record<RelationSignal, string> = {
  safe: "安全",
  caution: "注意",
  danger: "危険",
};

export interface RelationFactor {
  /** どの記録から来たか（面談・アンケート・ギャップ・組み合わせ・相談員の所感） */
  source: "面談" | "アンケート" | "ギャップ" | "組み合わせ" | "所感" | "自由記述" | "こだわり";
  text: string;
  /** 加点（マイナスは減点）。係数のときは null */
  points: number | null;
}

export interface RelationRisk {
  score: number;
  signal: RelationSignal;
  factors: RelationFactor[];
  /** ギャップによる係数（1 なら掛けていない） */
  multiplier: number;
  /** 面談の記録がない・アンケートの回答がないなど、材料が足りないこと */
  missing: string[];
  /** 関係づくりのための推奨アクション（判定3 に入れる） */
  actions: string[];
}

// 自由記述から拾う言葉（入居の理由・ご要望・以前のアンケートの「困ったこと」）
const EXHAUSTION_WORDS = ["疲れ果て", "限界", "もう無理", "手に負えない", "任せたい", "丸投げ"];
const DEMAND_WORDS = ["不満", "対応が悪", "もっと良い", "ちゃんと", "責任", "訴え", "クレーム", "許せな", "納得できな"];

const text = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export function signalOf(score: number): RelationSignal {
  if (score >= 60) return "danger";
  if (score >= 30) return "caution";
  return "safe";
}

export function relationRisk({
  interview,
  answers,
  profile,
  gaps,
  contact,
  textFindings,
  insistence,
  insistenceWeight,
}: {
  interview: Interview | null | undefined;
  answers: SurveyAnswers | null;
  profile: ResidentProfile;
  /** 表示量の設定で絞る前の、すべてのずれ */
  gaps: Gap[];
  /** 連絡体制のずれ（ご家族の希望 − 施設の体制。V2 アンケートのみ） */
  contact?: { regular: number; adhoc: number };
  /** 自由記述の AI 解析の所見（スタッフが外したものを除く）。あれば、言葉のリストで拾う代わりにこちらを使う */
  textFindings?: TextFinding[];
  /** こだわりの強さと、施設が選んだ足し方 */
  insistence?: Insistence | null;
  insistenceWeight?: InsistenceWeight;
}): RelationRisk {
  const factors: RelationFactor[] = [];
  const missing: string[] = [];
  const add = (source: RelationFactor["source"], t: string, points: number) => factors.push({ source, text: t, points });

  // ---- A. 面談でのご家族の言動 ----
  const demands = interview?.demands ?? [];
  const highDemand =
    demands.includes("reportEveryInjury") ||
    demands.includes("specialTreatment") ||
    demands.includes("zeroRisk") ||
    answers?.f_reportFrequency === "daily" ||
    answers?.v_regularContact === "daily" ||
    answers?.v_adhocContact === "diary" ||
    answers?.v_adhocContact === "anytime";
  if (!interview) {
    missing.push("家族面談の記録がありません（面談で記録すると、ご家族の言動をスコアに入れます）");
  } else {
    const a = interview.attitudes;
    if (a.includes("highPressure")) add("面談", "面談時の態度が高圧的・タメ口だった", 20);
    if (a.includes("interrupts")) add("面談", "説明を遮る・自分の話ばかりする様子があった", 18);
    if (a.includes("condescending")) add("面談", "スタッフを見下す発言があった", 20);
    if (a.includes("cooperative")) add("面談", "協力的・傾聴姿勢があった", -10);
    // A-2〜A-4: 選んだ選択肢の合計（1つの設問で +25・−10 まで）
    const scored = [
      ["A-2 移る理由", LEAVE_REASONS, interview.leaveReasons],
      ["A-3 要求の水準", DEMAND_LEVELS, interview.demands],
      ["A-4 親族間の関係", FAMILY_RELATIONS, interview.familyRelations],
    ] as const;
    for (const [title, options, selected] of scored) {
      const picked = (options as readonly ScoredOption<string>[]).filter((o) => (selected as readonly string[]).includes(o.value));
      if (picked.length === 0) continue;
      const total = scoredTotal(options as readonly ScoredOption<string>[], selected as string[]);
      if (total !== 0) add("面談", `${title}：${picked.map((o) => o.label).join("、")}`, total);
    }

    // 特別な組み合わせ: ご家族の要求が高い ＋ ご本人に暴言・暴力がある
    const aggression =
      interview.bpsd.includes("aggression") || interview.bpsd.includes("violence") || profile.cognition.aggression || profile.cognition.violence;
    if (highDemand && aggression) add("組み合わせ", "ご家族の要求が高く、ご本人に暴言・暴力がある（現場の負担と苦情が重なりやすい）", 20);
    // 急変・事故が多い ＋ 都度の報告を求める
    const acute = interview.acuteRisk === "high" || ACUTE_RISK_ITEMS.filter((r) => profile.risk[r.id]).length >= 2;
    if (acute && (demands.includes("reportEveryInjury") || answers?.f_reportFrequency === "daily")) {
      add("組み合わせ", "急変・事故のリスクが高く、細かい報告を求めている（報告の回数が増え、漏れが苦情になりやすい）", 12);
    }
  }

  // ---- アンケートの回答 ----
  if (!answers) {
    missing.push("家族アンケートの回答がありません");
  } else {
    if (answers.f_otherFamily === "involved") add("アンケート", "申込者のほかにも、強く関わるご家族がいる", 5);
    if (answers.f_reportFrequency === "daily") add("アンケート", "毎日の様子を細かく知りたいと希望している", 10);
    if (answers.f_priority === "absoluteSafety") add("アンケート", "事故が「絶対に」起きない安全管理を一番に望んでいる（転倒＝施設の過失と考えやすい）", 12);
    if (answers.q3_falls === "noInjury") add("アンケート", "ケガが起きないことを強く望んでいる", 10);

    // ---- V2 アンケート（v_ で始まる設問）。面談で同じことを記録していれば二重には数えない ----
    const rel = interview?.familyRelations ?? [];
    const consult = answers.v_familyConsult;
    if (consult === "divided" && !rel.includes("othersInterfere")) add("アンケート", "入居の方針について、親族の意見がまだ分かれている", 10);
    if (consult === "notTold" && !rel.includes("distantRelative")) add("アンケート", "普段関わらない親族に、まだ詳しく話していない（後から反対・クレームが出やすい）", 15);
    if (consult === "costPending" && !rel.includes("money")) add("アンケート", "費用の分担や方針を、これから親族間で話し合う予定", 10);
    const reasons = Array.isArray(answers.v_reasons) ? answers.v_reasons : [];
    if (reasons.includes("early") && !interview?.leaveReasons.includes("early")) add("アンケート", "困る前の「早めの入居」を考えている（介護の苦労が少なく、期待が高くなりやすい）", 10);
    if (reasons.includes("dissatisfied") && !interview?.leaveReasons.includes("complaint")) add("アンケート", "今（以前）の施設・病院の対応に不満・不安がある", 15);
    if (answers.v_adhocContact === "anytime") add("アンケート", "夜間・早朝でも、少しの変化で即座に電話してほしいと希望している", 15);
    if (contact) {
      const worst = Math.max(contact.regular, contact.adhoc);
      if (worst >= 2) add("アンケート", "連絡の希望が、施設の連絡体制より2段階以上細かい", 15);
      else if (worst >= 1) add("アンケート", "連絡の希望が、施設の連絡体制より細かい", 5);
    }
    if (answers.v_safetyBalance === "prevention") add("アンケート", "事故が起きないよう「徹底した見守り」を求めている（ゼロリスク志向）", 15);
    if (answers.v_safetyBalance === "investigate") add("アンケート", "事故のときは原因究明と再発防止策の報告を必ず求めたい（訴訟リスクの予備軍）", 15);
    if ((answers.v_familyRole === "facility" || answers.v_familyRole === "delegateAll") && !interview?.demands.includes("delegateAll")) {
      add("アンケート", "通院・買い物なども含め、生活全般を施設に任せたい（お客様意識が強くなりやすい）", 10);
    }
    if (answers.v_endOfLife === "familySplit") add("アンケート", "看取り・急変時の方針について、親族の意見がまとまっていない", 10);
    // 組み合わせ: 介護の経験が少ない ＋ 要求が高い
    const inexperienced = ["services", "alone", "facility", "hospital"].includes(text(answers.v_caregiver));
    const demanding =
      ["small", "diary", "anytime"].includes(text(answers.v_adhocContact)) ||
      ["prevention", "investigate"].includes(text(answers.v_safetyBalance));
    if (inexperienced && demanding) add("組み合わせ", "ご家族による介護の経験が少なく、施設への要求が高い（苦労を知らないぶん期待が高くなりやすい）", 10);

    const free = [
      text(answers.f_reason),
      text(answers.f_requests),
      text(answers.q8_pastExperience),
      text(answers.v_personality),
      text(answers.v_pastServices),
      text(answers.v_concerns),
      ...Object.keys(answers)
        .filter((k) => k.startsWith("v_") && k.endsWith("_other"))
        .map((k) => text(answers[k])),
    ].join("\n");
    // 自由記述の AI 解析がないとき（以前の判定・AI 未実行）だけ、言葉のリストで拾う
    if (!textFindings) {
      const exhausted = EXHAUSTION_WORDS.filter((w) => free.includes(w));
      if (exhausted.length) add("アンケート", `自由記述に介護の負担・限界を表す言葉がある（${exhausted.join("、")}）`, 5);
      const demands = DEMAND_WORDS.filter((w) => free.includes(w));
      if (demands.length) add("アンケート", `自由記述に以前のケアへの不満・要求を表す言葉がある（${demands.join("、")}）`, 8);
    }
  }

  // ---- 自由記述の AI 解析（強さ × 5 点、合計 30 点まで） ----
  if (textFindings) {
    for (const { group, points } of findingPoints(textFindings)) {
      const quotes = group.findings.map((f) => `「${f.quote}」（${f.source}）`).join("／");
      if (points > 0) add("自由記述", `${findingLabel(group.kind)}：${quotes}`, points);
    }
  }

  // ---- こだわりの強さ（施設が受け入れ設定で選んだ分だけ足す） ----
  if (insistence) {
    const p = INSISTENCE_POINTS[insistenceWeight ?? "none"][insistence.level];
    if (p > 0) add("こだわり", `こだわりの強さ：${INSISTENCE_LABELS[insistence.level]}（${insistenceText(insistence)}）`, p);
  }

  let base = factors.reduce((s, f) => s + (f.points ?? 0), 0);

  // ---- ギャップによる係数: ご家族が状態を軽く見ているほど強く掛ける ----
  const perception = gaps.filter((g) => g.kind === "perception");
  const big = perception.filter((g) => g.level === "大").length;
  const mid = perception.filter((g) => g.level === "中").length;
  const multiplier = Math.min(1.8, 1 + big * 0.2 + mid * 0.1);
  if (multiplier > 1) {
    factors.push({
      source: "ギャップ",
      text: `ご家族の認識と資料の差（大 ${big}件・中 ${mid}件）。「もっとできるはず」という期待とのすれ違いになりやすいため、点数に ×${multiplier.toFixed(1)} を掛けた`,
      points: null,
    });
    base = base * multiplier;
  }

  // ---- 相談員の所感（最終補正）: 3 を中心に ±12 点 ----
  if (interview?.staffConcern) {
    const c = (interview.staffConcern - 3) * 6;
    if (c !== 0) add("所感", `相談員の所感 ${interview.staffConcern}（1＝安全そう、5＝かなり要注意）`, c);
    base += c;
  }

  const score = Math.max(0, Math.min(100, Math.round(base)));
  const risk = { score, signal: signalOf(score), factors, multiplier, missing, actions: [] as string[] };
  risk.actions = relationActions(risk, interview, answers);
  return risk;
}

/** スコアと内訳から、関係づくりのための推奨アクションを出す */
export function relationActions(r: Pick<RelationRisk, "signal" | "multiplier">, interview: Interview | null | undefined, answers: SurveyAnswers | null): string[] {
  const out: string[] = [];
  if (r.signal === "safe") return out;
  out.push("入居前の説明は、施設長または管理者が同席して行い、説明した内容と日時を記録に残す");
  const rel = interview?.familyRelations ?? [];
  const dem = interview?.demands ?? [];
  if (
    rel.includes("othersInterfere") ||
    rel.includes("distantRelative") ||
    answers?.f_otherFamily === "involved" ||
    answers?.v_familyConsult === "divided" ||
    answers?.v_familyConsult === "notTold" ||
    answers?.v_endOfLife === "familySplit"
  ) {
    out.push("施設からの連絡と相談の窓口になるキーパーソンを一人に決めてもらい、書面に残す");
  }
  if (
    dem.includes("reportEveryInjury") ||
    answers?.f_reportFrequency === "daily" ||
    answers?.v_adhocContact === "anytime" ||
    answers?.v_adhocContact === "diary" ||
    answers?.v_regularContact === "daily"
  ) {
    out.push("どんなときに・どの方法で連絡するか（連絡のルール）を文書で取り決め、ご家族の署名をもらう");
  }
  if (dem.includes("delegateAll") || rel.includes("keyPersonUninvolved") || answers?.v_familyRole === "facility" || answers?.v_familyRole === "delegateAll") {
    out.push("通院の付き添い・日用品の補充など、ご家族にお願いすることを一覧にして入居前に合意する");
  }
  if (rel.includes("money") || answers?.v_familyConsult === "costPending") {
    out.push("費用を負担する方と支払い方法を、契約前に書面で確認する");
  }
  if (interview?.leaveReasons.includes("evicted")) {
    out.push("ご家族の同意を得て、前の施設に退去の経緯と、そこで困ったことを確認する");
  }
  if (dem.includes("specialTreatment")) {
    out.push("施設で対応できること・できないことを一覧にして説明し、個別対応の範囲を入居前に合意する");
  }
  if (
    answers?.f_priority === "absoluteSafety" ||
    answers?.q3_falls === "noInjury" ||
    dem.includes("zeroRisk") ||
    answers?.v_safetyBalance === "prevention" ||
    answers?.v_safetyBalance === "investigate"
  ) {
    out.push("転倒などを完全には防げないことを説明し、転倒リスク説明・同意書（念書）を交わしてから入居する");
  }
  if (r.multiplier > 1) {
    out.push("ご本人の今の状態（資料と面談の内容）を、ご家族と一緒に見学・面談で確認してから契約する");
  }
  if (r.signal === "danger") {
    out.push("受け入れるかどうかを、入居判定会議で施設長と複数の職員で検討する");
  }
  return out;
}
