import { handle, readJson, requireAdmin, requireStaff } from "@/lib/server/http";
import { getLogo, setLogo } from "@/lib/server/repo";

// 施設のロゴ（家族アンケート・印刷用の案内・QR コードに出す）。見るのはスタッフ全員、変えるのは管理者だけ
export const GET = handle(async (req: Request) => {
  const staff = await requireStaff(req);
  return Response.json({ logo: await getLogo(staff.facilityId) });
});

export const PUT = handle(async (req: Request) => {
  const staff = await requireStaff(req);
  requireAdmin(staff);
  const { logo } = await readJson<{ logo?: unknown }>(req);
  await setLogo(staff.facilityId, typeof logo === "string" ? logo : null);
  return Response.json({ logo: await getLogo(staff.facilityId) });
});
