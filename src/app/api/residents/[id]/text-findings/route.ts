import { findingKey } from "@/lib/domain/textRisk";
import { handle, HttpError, readJson, requireStaff } from "@/lib/server/http";
import { getResident, setTextAnalysis } from "@/lib/server/repo";

// 自由記述の AI 解析の所見を「該当しない」で外す／戻す。点数に入れるかどうかは、次の判定から変わる。
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/text-findings">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  const body = await readJson<{ key?: unknown; dismissed?: unknown }>(req);
  const resident = await getResident(staff.facilityId, id);
  const a = resident.textAnalysis;
  const key = typeof body.key === "string" ? body.key : "";
  if (!a || !a.findings.some((f) => findingKey(f) === key)) throw new HttpError(404, "所見が見つかりません");
  const dismissed = body.dismissed === true ? [...new Set([...a.dismissed, key])] : a.dismissed.filter((k) => k !== key);
  await setTextAnalysis(staff.facilityId, id, { ...a, dismissed });
  return Response.json({ textAnalysis: { ...a, dismissed } });
});
