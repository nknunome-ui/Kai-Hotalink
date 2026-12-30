import { describe, expect, it } from "vitest";
import { insistence, levelOf, textPointsOf } from "./insistence";
import { emptyInterview, type Interview } from "./interview";
import { judge } from "./judge";
import { defaultSettings, sanitizeSettings, validateSettings } from "./presets";
import { emptyProfile } from "./types";

const interview = (patch: Partial<Interview>): Interview => ({
  ...emptyInterview(),
  recordedAt: "2026-11-01T00:00:00.000Z",
  recordedBy: "staff@a.jp",
  ...patch,
});

describe("こだわりの強さ", () => {
  it("面談もアンケートもなければ出さない", () => {
    expect(insistence(null, null)).toBeNull();
  });

  it("記入量の点と、弱・中・強の境目", () => {
    expect([textPointsOf(0), textPointsOf(149), textPointsOf(150), textPointsOf(400), textPointsOf(800)]).toEqual([0, 0, 1, 2, 3]);
    expect([levelOf(0), levelOf(1), levelOf(2), levelOf(3), levelOf(4)]).toEqual(["low", "low", "mid", "mid", "high"]);
  });

  it("要望を数え、面談の要求も足す。空白は文字数に数えない", () => {
    const i = insistence(
      {
        v_regularContact: "daily",
        v_adhocContact: "anytime",
        v_safetyBalance: "investigate",
        v_familyRole: "delegateAll",
        v_concerns: "あ".repeat(300) + "   \n  ",
        v_safetyBalance_other: "い".repeat(120),
      },
      interview({ demands: ["specialTreatment", "followsPolicy"] }),
    )!;
    expect(i.demands).toEqual([
      "定期の連絡を週2回以上希望",
      "夜間・早朝でも即座の電話を希望",
      "事故の原因究明と再発防止策の報告を希望",
      "生活全般を施設に任せたい",
      "選択肢にない希望を「その他」に記入",
      "面談：個別対応・特別扱いを強く希望",
    ]);
    expect(i.chars).toBe(420);
    expect(i).toMatchObject({ textPoints: 2, score: 8, level: "high" });
  });

  it("おだやかな回答なら弱", () => {
    const i = insistence({ v_regularContact: "monthly", v_adhocContact: "special", v_safetyBalance: "balance", v_familyRole: "active", v_concerns: "よろしくお願いします" }, null)!;
    expect(i).toMatchObject({ level: "low", demands: [], score: 0 });
  });

  it("受け入れ設定の足し方どおりにカスハラ予測へ足す（表示はどれでも出る）", () => {
    const answers = { v_regularContact: "daily", v_adhocContact: "diary", v_safetyBalance: "prevention", v_familyRole: "facility" };
    const run = (w: "none" | "low" | "high") => judge({ residentName: "", profile: emptyProfile(), settings: { ...defaultSettings(), insistenceWeight: w }, answers, interview: null });
    const none = run("none");
    const low = run("low");
    const high = run("high");
    expect(none.insistence?.level).toBe("high");
    expect(none.relation!.factors.some((f) => f.source === "こだわり")).toBe(false);
    expect(low.relation!.factors.find((f) => f.source === "こだわり")?.points).toBe(10);
    expect(high.relation!.factors.find((f) => f.source === "こだわり")?.points).toBe(20);
    expect(high.relation!.score - none.relation!.score).toBe(20);
  });

  it("以前の設定（足し方なし）は「少し足す」として読み、おかしな値は弾く", () => {
    const { insistenceWeight: _omit, ...old } = defaultSettings();
    void _omit;
    expect(sanitizeSettings(old as never)!.insistenceWeight).toBe("low");
    expect(validateSettings({ ...defaultSettings(), insistenceWeight: "max" as never })).toMatch(/こだわり/);
  });
});
