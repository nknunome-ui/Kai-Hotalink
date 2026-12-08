import { describe, expect, it } from "vitest";
import { relationRisk } from "./relation";
import { activeFindings, collectTextSources, findingKey, findingPoints, normalizeFindings, type TextFinding } from "./textRisk";
import { emptyProfile } from "./types";

const f = (kind: TextFinding["kind"], strength: TextFinding["strength"], quote: string): TextFinding => ({ kind, strength, quote, source: "アンケート問14" });

describe("自由記述の AI 解析", () => {
  it("AI の答えは知っている種類だけ残し、根拠がどの記録にあるかは抜き書きから決める", () => {
    const sources = [
      { source: "アンケート問14", text: "前の施設は対応が悪く、信用できない。" },
      { source: "面談 A-5 所感メモ", text: "終始穏やか。" },
    ];
    const out = normalizeFindings(
      [
        { kind: "blame", strength: 5, quote: "前の施設は対応が悪く", source: "でたらめ" },
        { kind: "unknown", strength: 2, quote: "x", source: "" },
        { kind: "blame", strength: 1, quote: "前の施設は対応が悪く", source: "" }, // 重複
        { kind: "money", strength: 2, quote: "", source: "" }, // 抜き書きなし
      ],
      sources,
    );
    expect(out).toEqual([{ kind: "blame", strength: 3, quote: "前の施設は対応が悪く", source: "アンケート問14" }]);
  });

  it("点数は種類ごとに1回（いちばん強い所見の強さ × 5 点）、合計 30 点まで。外した所見は数えない", () => {
    const list = [f("aggressive", 3, "a"), f("excessive", 3, "b"), f("zeroRisk", 2, "c"), f("money", 1, "d")];
    expect(findingPoints(list).map((x) => x.points)).toEqual([15, 15, 0, 0]);
    // 同じ種類が2か所あっても1回だけ
    const same = findingPoints([f("selfRefusal", 2, "帰宅願望が強い"), f("selfRefusal", 1, "納得しているか不明")]);
    expect(same).toHaveLength(1);
    expect(same[0]).toMatchObject({ points: 10, group: { kind: "selfRefusal", strength: 2 } });
    expect(same[0].group.findings).toHaveLength(2);
    const analysis = { at: "", model: "mock", hash: "", findings: list, dismissed: [findingKey(list[0])] };
    expect(activeFindings(analysis).map((x) => x.quote)).toEqual(["b", "c", "d"]);
  });

  it("カスハラ予測スコアには根拠つきで入り、AI の解析があるときは言葉のリストでは拾わない", () => {
    const answers = { f_reason: "前の施設の対応が悪かった" };
    const words = relationRisk({ interview: null, answers, profile: emptyProfile(), gaps: [] });
    expect(words.factors.some((x) => x.text.startsWith("自由記述に以前のケアへの不満"))).toBe(true);
    const ai = relationRisk({ interview: null, answers, profile: emptyProfile(), gaps: [], textFindings: [f("blame", 2, "前の施設の対応が悪かった")] });
    expect(ai.factors).toEqual([{ source: "自由記述", text: "他人のせいにする傾向：「前の施設の対応が悪かった」（アンケート問14）", points: 10 }]);
  });

  it("解析にかける文章を、面談・申し送り・アンケートから集める", () => {
    const sources = collectTextSources({
      profile: { ...emptyProfile(), summary: "高血圧" },
      interviewNotes: "",
      priorFacilityNotes: "夜間に大声",
      interview: null,
      survey: {
        issuedAt: "",
        expiresAt: "",
        submittedAt: "2026-12-01",
        questionIds: [],
        pastExperienceSummary: null,
        answers: { v_pastServices: "連絡が少なかった", v_reasons_other: "兄に頼まれた" },
      },
    });
    expect(sources.map((s) => s.source)).toEqual([
      "状態の確認：補足",
      "前施設・ケアマネからの申し送り",
      "アンケート問14（これまでの病院・施設の対応）",
      "アンケート「その他」（reasons）",
    ]);
  });
});
