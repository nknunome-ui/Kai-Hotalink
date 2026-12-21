import { parseOutcome } from "@/lib/domain/pilot";
import { handle, HttpError, readJson, requireStaff } from "@/lib/server/http";
import { isPilot, setOutcome } from "@/lib/server/repo";

// その後の結果（受け入れたか・入居後のトラブル）。パイロット施設だけが入力できる
export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/residents/[id]/outcome">) => {
  const staff = await requireStaff(req);
  const { id } = await ctx.params;
  if (!(await isPilot(staff.facilityId))) throw new HttpError(403, "この施設では使えません");
  const body = await readJson<{ outcome?: unknown }>(req);
  let outcome = null;
  if (body.outcome !== null) {
    outcome = parseOutcome(body.outcome, staff.email ?? staff.uid, new Date().toISOString());
    if (!outcome) throw new HttpError(400, "結果の内容を確かめてください");
  }
  return Response.json({ resident: await setOutcome(staff.facilityId, id, outcome) });
});
