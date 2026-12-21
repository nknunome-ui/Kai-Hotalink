import { deleteFacility } from "@/lib/server/accounts";
import { handle, HttpError, readJson, requireOperator } from "@/lib/server/http";
import { setPilot } from "@/lib/server/repo";

// 運営者向け: 施設を削除する（確認のため施設名の入力が必要）
export const DELETE = handle(async (req: Request, ctx: RouteContext<"/api/operator/facilities/[id]">) => {
  await requireOperator(req);
  const { id } = await ctx.params;
  const body = await readJson<{ confirmName?: unknown }>(req);
  return Response.json(await deleteFacility(id, String(body.confirmName ?? "")));
});

// 運営者向け: パイロット施設（実証導入）の印を付ける・外す
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/operator/facilities/[id]">) => {
  await requireOperator(req);
  const { id } = await ctx.params;
  const body = await readJson<{ pilot?: unknown }>(req);
  if (typeof body.pilot !== "boolean") throw new HttpError(400, "pilot は true か false にしてください");
  await setPilot(id, body.pilot);
  return Response.json({ id, pilot: body.pilot });
});
