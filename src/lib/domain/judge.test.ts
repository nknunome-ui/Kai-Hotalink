import { describe, expect, it } from "vitest";
import { judge, knockouts, categoryScores, filterGaps } from "./judge";
import { defaultSettings, PRESETS, validateSettings } from "./presets";
import { buildSurveyV1, surveyByIds, validateAnswers } from "./survey";
import { emptyInterview, interviewChecklist } from "./interview";
import { emptyProfile, type ResidentProfile } from "./types";

function profile(patch: (p: ResidentProfile) => void): ResidentProfile {
  const p = emptyProfile();
  patch(p);
  return p;
}

const settings = () => {
  const s = defaultSettings("ひだまりの家");
  s.acceptance.medical.suctionOral = "day";
  s.acceptance.nurseStaffing = "day";
  return s;
};

describe("足切り", () => {
  it("企画書の例: 夜間のたん吸引が必要で施設が日中のみ → D と原因", () => {
    const p = profile((p) => {
      p.careLevel = 5;
      p.medical.suctionOral = "night";
      p.physical.fallsLastYear = 2;
    });
    const r = judge({ residentName: "山田", profile: p, settings: settings(), answers: null });
    expect(r.grade).toBe("D");
    expect(r.reasons[0]).toMatchObject({ impact: "knockout", text: "夜間の喀痰吸引（口腔内・鼻腔内）が必要だが、施設は夜間に対応できない" });
    expect(r.documents).toHaveLength(0);
  });

  it("足切り2つ以上 → E", () => {
    const p = profile((p) => {
      p.medical.tppv = "day";
      p.medical.tracheostomy = "day";
    });
    expect(knockouts(p, settings().acceptance)).toHaveLength(2);
    expect(judge({ residentName: "", profile: p, settings: settings(), answers: null }).grade).toBe("E");
  });

  it("要介護度の範囲外（上も下も）", () => {
    const s = settings();
    s.acceptance.careLevels[7] = "no";
    s.acceptance.careLevels[0] = "no"; // 自立の方は受け入れない
    expect(knockouts(profile((p) => (p.careLevel = 7)), s.acceptance)[0].text).toContain("要介護5");
    expect(knockouts(profile((p) => (p.careLevel = 0)), s.acceptance)[0]).toMatchObject({ impact: "knockout", text: "要介護度（自立）が受け入れ範囲外" });
    expect(knockouts(profile((p) => (p.careLevel = 1)), s.acceptance)).toHaveLength(0);
  });

  it("「検討」にした項目に当てはまると、点数がよくても C。受け入れ範囲外があれば D のまま", () => {
    const s = settings();
    s.acceptance.careLevels[6] = "review";
    s.acceptance.medical.insulin = "review";
    const p = profile((p) => (p.careLevel = 6));
    const r = judge({ residentName: "", profile: p, settings: s, answers: null });
    expect(r.grade).toBe("C");
    expect(r.reasons[0]).toMatchObject({ impact: "review", text: "要介護度（要介護4）は、施設で「検討」にしている範囲" });

    p.medical.insulin = "day";
    expect(knockouts(p, s.acceptance).filter((x) => x.impact === "review")).toHaveLength(2);
    p.medical.tppv = "day";
    expect(judge({ residentName: "", profile: p, settings: s, answers: null }).grade).toBe("D");
  });
});

describe("項目スコアと ABCDE", () => {
  it("自立の方は A", () => {
    const r = judge({ residentName: "", profile: emptyProfile(), settings: settings(), answers: null });
    expect(r.grade).toBe("A");
    expect(r.riskScore).toBe(0);
  });

  it("企画書の例: たん吸引不要・転倒リスクあり → 転倒で B、同意書を作成", () => {
    const p = profile((p) => {
      p.careLevel = 5;
      p.physical.fallsLastYear = 2;
    });
    const r = judge({ residentName: "山田", profile: p, settings: settings(), answers: null });
    expect(r.grade).toBe("B");
    expect(r.documents.map((d) => d.kind)).toContain("fall-consent");
    expect(r.documents.find((d) => d.kind === "fall-consent")!.body).toContain("山田様");
  });

  it("スコアは各カテゴリ 10 で頭打ち", () => {
    const p = profile((p) => {
      p.medical.tubeGastric = "day";
      p.medical.tracheostomy = "day";
      p.medical.oxygen = "day";
      p.medical.hemodialysis = "day";
    });
    expect(categoryScores(p).medical).toBe(10);
  });

  it("プリセットで重みを変えると判定が変わる", () => {
    const p = profile((p) => {
      p.cognition.independence = 3;
      p.cognition.wandering = true;
      p.physical.mobility = "full";
    });
    const std = settings();
    const dem = settings();
    dem.weights = { ...PRESETS.dementia.weights };
    const a = judge({ residentName: "", profile: p, settings: std, answers: null });
    const b = judge({ residentName: "", profile: p, settings: dem, answers: null });
    expect(b.riskScore).toBeLessThan(a.riskScore);
  });

  it("同じ入力なら同じ結果", () => {
    const p = profile((p) => (p.medical.oxygen = "day"));
    const r1 = judge({ residentName: "", profile: p, settings: settings(), answers: null });
    const r2 = judge({ residentName: "", profile: p, settings: settings(), answers: null });
    expect(r1).toEqual(r2);
  });
});

describe("期待値のずれ", () => {
  const severe = profile((p) => {
    p.careLevel = 7;
    p.medical.tubeGastric = "day";
    p.medical.suctionOral = "day";
    p.physical.mobility = "bedridden";
  });

  it("家族の回答は ABCDE に影響しない", () => {
    const s = settings();
    const calm = judge({ residentName: "", profile: severe, settings: s, answers: { q5_endOfLife: "consult" } });
    const gap = judge({ residentName: "", profile: severe, settings: s, answers: { q5_endOfLife: "allTreatment", q7_differentCare: "familyFirst" } });
    expect(gap.grade).toBe(calm.grade);
    expect(gap.riskScore).toBe(calm.riskScore);
  });

  it("重篤 × すべての医療処置を希望 → ずれ大（掛け合わせ）", () => {
    const r = judge({ residentName: "", profile: severe, settings: settings(), answers: { q5_endOfLife: "allTreatment" } });
    expect(r.gaps[0]).toMatchObject({ questionId: "q5_endOfLife", level: "中" });
    const light = judge({ residentName: "", profile: emptyProfile(), settings: { ...settings(), gapSensitivity: "high" }, answers: { q5_endOfLife: "allTreatment" } });
    expect(light.gaps[0].magnitude).toBeLessThan(r.gaps[0].magnitude);
  });

  it("丁寧な説明の希望はリスク扱いしない", () => {
    const r = judge({ residentName: "", profile: emptyProfile(), settings: { ...settings(), gapSensitivity: "high" }, answers: { q7_differentCare: "explain" } });
    expect(r.gaps).toHaveLength(0);
    expect(r.wishes).toContain("ケアの提案は、理由を十分に説明してから決めてほしい");
  });

  it("夜間看護師がいない施設で急変時に家族連絡を優先したい → ずれ", () => {
    const r = judge({ residentName: "", profile: severe, settings: settings(), answers: { q6_emergency: "contactFirst" } });
    expect(r.gaps.some((g) => g.questionId === "q6_emergency" && g.level === "大")).toBe(true);
  });

  it("表示感度で小さなずれを隠す", () => {
    const gaps = [
      { questionId: "a", level: "大" as const, magnitude: 5, explain: "" },
      { questionId: "b", level: "小" as const, magnitude: 1, explain: "" },
    ];
    expect(filterGaps(gaps, "low")).toHaveLength(1);
    expect(filterGaps(gaps, "high")).toHaveLength(2);
  });
});

describe("アンケート", () => {
  it("医療的ケアがあると急変時の設問を追加（動的生成）", () => {
    // 2026年11月版のアンケート（すでに送った URL の表示に使う）
    expect(buildSurveyV1(emptyProfile()).some((q) => q.id === "q6_emergency")).toBe(false);
    const p = profile((p) => (p.medical.tubeGastric = "day"));
    expect(buildSurveyV1(p).some((q) => q.id === "q6_emergency")).toBe(true);
  });

  it("以前のアンケート: 必須未回答・不正な値・選択数超過を弾く", () => {
    const qs = surveyByIds(["q1_expectation", "q2_habits", "q3_falls", "q4_contact", "q5_endOfLife", "q7_differentCare", "q8_pastExperience"]);
    expect(validateAnswers(qs, {})).toContain("未回答");
    const ok = {
      q1_expectation: ["safety"],
      q2_habits: "withinRules",
      q3_falls: "accept",
      q4_contact: ["incident"],
      q5_endOfLife: "consult",
      q7_differentCare: "collaborate",
    };
    expect(validateAnswers(qs, ok)).toBeNull();
    expect(validateAnswers(qs, { ...ok, q3_falls: "hack" })).not.toBeNull();
    expect(validateAnswers(qs, { ...ok, q1_expectation: ["safety", "medical", "wishes"] })).toContain("2つまで");
  });
});

describe("設定のチェック", () => {
  it("境目の順番と範囲", () => {
    const s = settings();
    expect(validateSettings(s)).toBeNull();
    expect(validateSettings({ ...s, thresholds: { a: 50, b: 40, c: 60 } })).not.toBeNull();
    expect(validateSettings({ ...s, weights: { medical: 0, physical: 0, cognition: 0 } })).not.toBeNull();
  });
});

describe("認知・行動の症状と、急変・事故のリスク", () => {
  it("新しい症状（妄想・異食・セクハラなど）も、認知・行動の点数と理由に入る", () => {
    const p = profile((p) => {
      p.cognition.delusion = true;
      p.cognition.dangerousBehavior = true;
      p.cognition.sexualHarassment = true;
    });
    expect(categoryScores(p).cognition).toBe(7);
    const r = judge({ residentName: "", profile: p, settings: settings(), answers: null });
    expect(r.reasons.find((x) => x.category === "cognition")?.text).toBe(
      "認知・行動面の対応が必要（被害妄想・物盗られ妄想、自己抜去・異食などの危険行為、セクハラ（性的な言動））",
    );
  });

  it("急変・事故のリスクがあれば A にはせず、急変時の対応方針の文案を作る", () => {
    const p = profile((p) => {
      p.risk.aspiration = true;
      p.risk.recentHospitalization = true;
    });
    const r = judge({ residentName: "山田", profile: p, settings: settings(), answers: null });
    expect(r.grade).toBe("B");
    expect(r.reasons).toContainEqual(
      expect.objectContaining({ impact: "condition", text: "急変・事故のリスクがある（誤嚥・むせ込みがある、直近6か月以内に入院・急変があった）" }),
    );
    expect(r.documents.map((d) => d.kind)).toContain("emergency-policy");
    expect(categoryScores(p).medical).toBe(2);
  });
});

describe("V2: 看護師の配置・行動ごとの受け入れ・本人の納得度", () => {
  it("看護師が平日のみの施設では、毎日の処置が必要なケアは C（看護師のいない日の対応を検討）", () => {
    const s = settings();
    s.acceptance.nurseStaffing = "weekdays";
    s.acceptance.medical.insulin = "both";
    const p = profile((p) => (p.medical.insulin = "day"));
    const r = judge({ residentName: "", profile: p, settings: s, answers: null });
    expect(r.grade).toBe("C");
    expect(r.reasons[0]).toMatchObject({ impact: "review", text: "看護師がいない日（土日など）にもインスリン注射が必要" });
    s.acceptance.nurseStaffing = "day";
    expect(judge({ residentName: "", profile: p, settings: s, answers: null }).grade).not.toBe("C");
  });

  it("症状ごとに受け入れの可否を決められ、面談の B-2 で分かった症状も判定に入る", () => {
    const s = settings();
    s.acceptance.behaviors.sexualHarassment = "no";
    const p = emptyProfile();
    expect(judge({ residentName: "", profile: p, settings: s, answers: null }).grade).toBe("A");
    const r = judge({
      residentName: "",
      profile: p,
      settings: s,
      answers: null,
      interview: { ...emptyInterview(), bpsd: ["sexualHarassment"], recordedAt: "", recordedBy: "" },
    });
    expect(r.grade).toBe("D");
    expect(r.reasons[0].text).toBe("セクハラ（性的な言動）への対応が難しい");
  });

  it("自立度の受け入れ範囲（M は初期設定で受け入れない）", () => {
    const p = profile((p) => (p.cognition.independence = 7));
    expect(knockouts(p, settings().acceptance)[0].text).toBe("認知症高齢者の日常生活自立度（M）が受け入れ範囲外");
    p.cognition.independence = 6;
    expect(knockouts(p, settings().acceptance)).toHaveLength(0);
  });

  it("ご本人が入居に納得していなければ A にはしない", () => {
    const r = judge({
      residentName: "",
      profile: emptyProfile(),
      settings: settings(),
      answers: null,
      interview: { ...emptyInterview(), consent: "notAgreed", recordedAt: "", recordedBy: "" },
    });
    expect(r.grade).toBe("B");
    expect(r.reasons.some((x) => x.text.startsWith("ご本人が入居に納得していない"))).toBe(true);
  });
});

describe("V2 アンケートの照合", () => {
  const base = { v_applicantName: "山田", v_contact: "090", v_relation: "childNear" };
  const run = (p: ResidentProfile, answers: Record<string, string | string[]>, mutate?: (s: ReturnType<typeof settings>) => void) => {
    const s = settings();
    mutate?.(s);
    return judge({ residentName: "", profile: p, settings: s, answers: { ...base, ...answers } });
  };

  it("「穏やか」と答えたのに資料に症状があれば、ずれ「大」。会う頻度が少ないとさらに重く見る", () => {
    const p = profile((p) => (p.cognition.delusion = true));
    const calm = run(p, { v_behaviors: ["calm"] }).gaps.find((g) => g.questionId === "v_behaviors")!;
    expect(calm).toMatchObject({ level: "大", kind: "perception" });
    expect(calm.explain).toContain("被害妄想・物盗られ妄想");
    const rare = run(p, { v_behaviors: ["calm"], v_visitFrequency: "rarely" }).gaps.find((g) => g.questionId === "v_behaviors")!;
    expect(rare.magnitude).toBeGreaterThan(calm.magnitude);
    expect(rare.explain).toContain("以前の元気な姿");
    // 挙げてくれていればずれにしない
    expect(run(p, { v_behaviors: ["stolen"] }).gaps.some((g) => g.questionId === "v_behaviors")).toBe(false);
  });

  it("連絡の希望と施設の連絡体制を段階の差で比べる（2段階以上で大・A は B に）", () => {
    const p = emptyProfile();
    const weekly = run(p, { v_regularContact: "weekly" }); // 施設は月1回 → 1段階
    expect(weekly.gaps.find((g) => g.questionId === "v_regularContact")?.level).toBe("中");
    expect(weekly.grade).toBe("A");
    const daily = run(p, { v_regularContact: "daily" });
    expect(daily.gaps.find((g) => g.questionId === "v_regularContact")?.level).toBe("大");
    expect(daily.grade).toBe("B");
    // 施設が毎日連絡する体制なら、ずれはない
    expect(run(p, { v_regularContact: "daily" }, (s) => (s.acceptance.regularContact = "daily")).gaps).toHaveLength(0);
    expect(run(p, { v_adhocContact: "anytime" }).relation!.factors.map((f) => f.text)).toEqual(
      expect.arrayContaining(["夜間・早朝でも、少しの変化で即座に電話してほしいと希望している", "連絡の希望が、施設の連絡体制より2段階以上細かい"]),
    );
  });

  it("面談で同じことを記録していれば、アンケートの加点は二重に数えない", () => {
    const answers = { v_familyConsult: "costPending" };
    const noInterview = run(emptyProfile(), answers).relation!;
    expect(noInterview.factors.some((f) => f.text.startsWith("費用の分担"))).toBe(true);
    const s = settings();
    const withInterview = judge({
      residentName: "",
      profile: emptyProfile(),
      settings: s,
      answers: { ...base, ...answers },
      interview: { ...emptyInterview(), familyRelations: ["money"], recordedAt: "", recordedBy: "" },
    }).relation!;
    expect(withInterview.factors.some((f) => f.text.startsWith("費用の分担"))).toBe(false);
    expect(withInterview.factors.some((f) => f.text.startsWith("A-4"))).toBe(true);
  });
});

describe("レポート用のまとめ", () => {
  it("判定に、状態のまとめとご家族の認識との比較を残す", () => {
    const p = profile((p) => {
      p.careLevel = 5;
      p.physical.mobility = "partial";
      p.cognition.independence = 4;
    });
    const r = judge({ residentName: "", profile: p, settings: settings(), answers: { v_careLevel: "3", v_mobility: "walk", v_cognition: "clear" } });
    expect(r.snapshot!.facts.find((f) => f.label === "要介護度")?.value).toBe("要介護3");
    expect(r.snapshot!.perception.map((x) => [x.item, x.familyLevel, x.actualLevel])).toEqual([
      ["要介護度", 3, 5],
      ["移動", 0, 2],
      ["もの忘れ", 0, 2],
    ]);
    // V2 アンケートの回答がなければ比較はしない
    expect(judge({ residentName: "", profile: p, settings: settings(), answers: null }).snapshot!.perception).toEqual([]);
  });
});

describe("2026年12月の変更: 暴言と暴力を分ける・認知・行動の重み", () => {
  it("暴力は暴言の倍の6点。初期設定ではどちらも受け入れない", () => {
    expect(categoryScores(profile((p) => (p.cognition.aggression = true))).cognition).toBe(3);
    expect(categoryScores(profile((p) => (p.cognition.violence = true))).cognition).toBe(6);
    const r = judge({ residentName: "", profile: profile((p) => (p.cognition.violence = true)), settings: settings(), answers: null });
    expect(r.reasons[0]).toMatchObject({ impact: "knockout", text: "暴力への対応が難しい" });
  });

  it("認知・行動は 1.5 倍の重さで総合リスク点に入る", () => {
    // 身体 6・認知 6 → (6 + 6×1.5) ÷ 35 × 100 = 43
    const p = profile((p) => {
      p.physical.mobility = "supervision";
      p.physical.fallsLastYear = 2;
      p.cognition.independence = 4;
      p.cognition.wandering = true;
    });
    expect(judge({ residentName: "", profile: p, settings: settings(), answers: null }).riskScore).toBe(43);
  });
});

describe("面談でご家族に確認すること（レポート用）", () => {
  it("面談の画面と同じ確認事項を、判定の記録にも残す", () => {
    const p = profile((p) => (p.physical.fallsLastYear = 2));
    const r = judge({ residentName: "", profile: p, settings: settings(), answers: null, uncertain: ["服薬の詳細が不明"] });
    expect(r.snapshot!.checklist).toEqual(interviewChecklist(p, ["服薬の詳細が不明"]));
    expect(r.snapshot!.checklist).toContain("服薬の詳細が不明");
  });
});
