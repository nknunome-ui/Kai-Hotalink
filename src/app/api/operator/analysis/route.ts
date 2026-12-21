import { analyzePilot } from "@/lib/domain/pilot";
import { handle, requireOperator } from "@/lib/server/http";
import { pilotData } from "@/lib/server/repo";

// 運営者向け: パイロット施設の結果の分析（入居者の名前は出さない）
export const GET = handle(async (req: Request) => {
  await requireOperator(req);
  return Response.json(analyzePilot(await pilotData()));
});
