import { buildSurvey } from "@/lib/domain/survey";
import { appOrigin, handle, requireStaff } from "@/lib/server/http";
import { currentSurveyToken, getResident, issueSurveyToken } from "@/lib/server/repo";

// 家族アンケートのURLを発行する（発行し直すと古いURLは使えなくなる）。
// 設問は今の入居者の状態から作る（医療的ケアがあれば急変時の設問を追加）。
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/survey-link">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  const resident = await getResident(staff.facilityId, id);
  const questionIds = buildSurvey(resident.profile).map((q) => q.id);
  const token = await issueSurveyToken(staff.facilityId, id, questionIds);
  const origin = appOrigin(req);
  return Response.json({
    url: `${origin}/survey/${token}`,
    resident: await getResident(staff.facilityId, id),
  });
});

// 発行済みの URL をもう一度表示する（QR コード・案内の印刷のため）。回答済み・期限切れなら url は null
export const GET = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/survey-link">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  const { token, reason } = await currentSurveyToken(staff.facilityId, id);
  return Response.json({ url: token ? `${appOrigin(req)}/survey/${token}` : null, reason: reason ?? null });
});
