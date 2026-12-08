import { findingKey } from "@/lib/domain/textRisk";
import { handle, HttpError, readJson, requireStaff } from "@/lib/server/http";
import { getResident, setTextAnalysis } from "@/lib/server/repo";

// 自由記述の AI 解析の所見を「該当しない」で外す／戻す。点数に入れるかどうかは、次の判定から変わる。
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/text-findings">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  const body = await readJson<{ key?: unknown; keys?: unknown; dismissed?: unknown }>(req);
  const resident = await getResident(staff.facilityId, id);
  const a = resident.textAnalysis;
  // 種類ごとにまとめた所見は、まとめて外す／戻す（keys）。1件だけなら key
  const keys = (Array.isArray(body.keys) ? body.keys : [body.key]).filter((k): k is string => typeof k === "string");
  const known = new Set((a?.findings ?? []).map(findingKey));
  if (!a || keys.length === 0 || keys.some((k) => !known.has(k))) throw new HttpError(404, "所見が見つかりません");
  const dismissed = body.dismissed === true ? [...new Set([...a.dismissed, ...keys])] : a.dismissed.filter((k) => !keys.includes(k));
  await setTextAnalysis(staff.facilityId, id, { ...a, dismissed });
  return Response.json({ textAnalysis: { ...a, dismissed } });
});
