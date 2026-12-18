import { judge } from "@/lib/domain/judge";
import { createHash } from "node:crypto";
import { activeFindings, collectTextSources, findingKey } from "@/lib/domain/textRisk";
import { analyzeFreeText, summarizePastExperience } from "@/lib/server/claude";
import { handle, HttpError, requireStaff } from "@/lib/server/http";
import { getResident, getSettings, saveJudgment, setPastExperienceSummary, setTextAnalysis } from "@/lib/server/repo";

export const maxDuration = 60;

// 判定はルール（lib/domain/judge.ts）で行う。AI は自由記述の要約と、所見の抜き書きにだけ使う（点数はルールで付ける）。
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/judge">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  const resident = await getResident(staff.facilityId, id);
  if (!resident.profile) throw new HttpError(400, "先に入居者の状態を登録してください");
  if (!resident.profileConfirmed) {
    throw new HttpError(400, "AI が読み取った状態をスタッフが確認・保存してから判定してください");
  }

  const { settings, version } = await getSettings(staff.facilityId);
  const answers = resident.survey?.submittedAt ? resident.survey.answers : null;

  let pastSummary = resident.survey?.pastExperienceSummary ?? null;
  // ご家族の自由記述（以前のアンケートは「困ったこと」、現在のアンケートは「入居の理由」と「ご要望」）
  const text = (id: string) => (typeof answers?.[id] === "string" ? (answers[id] as string).trim() : "");
  const pastText = [
    text("q8_pastExperience"),
    text("f_reason") && `入居を考えた理由：${text("f_reason")}`,
    text("f_requests") && `ご要望：${text("f_requests")}`,
    text("v_pastServices") && `これまでの病院・施設の対応：${text("v_pastServices")}`,
    text("v_concerns") && `心配なこと・ご要望：${text("v_concerns")}`,
  ]
    .filter(Boolean)
    .join("\n");
  if (pastText.trim() && !pastSummary) {
    try {
      pastSummary = await summarizePastExperience(pastText);
      await setPastExperienceSummary(staff.facilityId, id, pastSummary);
    } catch (e) {
      console.error("past experience summary failed", e);
      pastSummary = null;
    }
  }

  // 自由記述の AI 解析（文章が前回と同じなら、前回の結果とスタッフが外した所見をそのまま使う）
  const sources = collectTextSources(resident);
  const hash = createHash("sha256").update(JSON.stringify(sources)).digest("hex");
  let analysis = resident.textAnalysis;
  if (!analysis || analysis.hash !== hash) {
    try {
      const { findings, model } = await analyzeFreeText(sources);
      const keys = new Set(findings.map(findingKey));
      analysis = {
        at: new Date().toISOString(),
        model,
        hash,
        findings,
        dismissed: (resident.textAnalysis?.dismissed ?? []).filter((k) => keys.has(k)),
      };
      await setTextAnalysis(staff.facilityId, id, analysis);
    } catch (e) {
      // 解析に失敗しても判定は止めない（言葉のリストで拾う方式になる）
      console.error("free text analysis failed", e);
      analysis = null;
    }
  }

  const result = judge({
    residentName: resident.name,
    profile: resident.profile,
    settings,
    answers,
    interview: resident.interview,
    textFindings: analysis ? activeFindings(analysis) : undefined,
    uncertain: resident.extraction?.uncertain ?? [],
  });
  const record = await saveJudgment(staff, id, result, version, pastSummary);
  return Response.json({ judgment: record });
});
