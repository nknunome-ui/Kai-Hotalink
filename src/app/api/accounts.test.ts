// スタッフ管理・施設の追加の API テスト。Firebase の認証は、メモリ上の偽物で置き換える。
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryDb } from "@/lib/server/memoryDb";

interface FakeUser {
  uid: string;
  email: string;
  disabled: boolean;
  customClaims?: Record<string, unknown>;
  metadata: { creationTime?: string; lastSignInTime?: string };
}

const state = vi.hoisted(() => ({
  mem: null as unknown as MemoryDb,
  users: new Map<string, FakeUser>(),
  revoked: [] as string[],
  seq: 0,
  files: new Set<string>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/lib/server/firebaseAdmin", () => {
  const files = state.files;
  const byEmail = (email: string) => [...state.users.values()].find((u) => u.email === email);
  return {
    db: () => state.mem,
    bucket: () => ({
      deleteFiles: async ({ prefix }: { prefix: string }) => {
        for (const f of [...files]) if (f.startsWith(prefix)) files.delete(f);
      },
    }),
    adminAuth: () => ({
      // トークンは「uid」をそのまま使う
      verifyIdToken: async (token: string) => {
        const u = state.users.get(token);
        if (!u || u.disabled) throw new Error("invalid");
        return { uid: u.uid, email: u.email, ...u.customClaims };
      },
      listUsers: async () => ({ users: [...state.users.values()], pageToken: undefined }),
      getUser: async (uid: string) => {
        const u = state.users.get(uid);
        if (!u) throw new Error("not found");
        return u;
      },
      getUserByEmail: async (email: string) => {
        const u = byEmail(email);
        if (!u) throw new Error("not found");
        return u;
      },
      createUser: async ({ email }: { email: string }) => {
        const u: FakeUser = { uid: `new${++state.seq}`, email, disabled: false, metadata: { creationTime: new Date().toUTCString() } };
        state.users.set(u.uid, u);
        return u;
      },
      setCustomUserClaims: async (uid: string, claims: Record<string, unknown>) => {
        state.users.get(uid)!.customClaims = claims;
      },
      updateUser: async (uid: string, patch: Partial<FakeUser>) => Object.assign(state.users.get(uid)!, patch),
      revokeRefreshTokens: async (uid: string) => void state.revoked.push(uid),
      deleteUsers: async (uids: string[]) => {
        for (const u of uids) state.users.delete(u);
        return { successCount: uids.length, failureCount: 0, errors: [] };
      },
      generatePasswordResetLink: async (email: string) =>
        `https://example.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=code-for-${email}&apiKey=x`,
    }),
  };
});

const staffRoute = await import("./staff/route");
const staffOne = await import("./staff/[uid]/route");
const facilities = await import("./operator/facilities/route");
const facilityAdmins = await import("./operator/facilities/[id]/admins/route");
const staffLink = await import("./staff/[uid]/setup-link/route");
const facilityOne = await import("./operator/facilities/[id]/route");
const adminLink = await import("./operator/facilities/[id]/admins/[uid]/setup-link/route");
const me = await import("./me/route");
const staffInvite = await import("./staff/[uid]/invite/route");
const adminInvite = await import("./operator/facilities/[id]/admins/[uid]/invite/route");
const passwordReset = await import("./auth/password-reset/route");
const analysis = await import("./operator/analysis/route");
const outcomeRoute = await import("./residents/[id]/outcome/route");

const req = (token: string | null, body?: unknown, method = body ? "POST" : "GET") =>
  new Request("http://localhost/api", {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = <T,>(p: T) => ({ params: Promise.resolve(p) }) as never;
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

const user = (uid: string, email: string, claims?: Record<string, unknown>) =>
  state.users.set(uid, { uid, email, disabled: false, customClaims: claims, metadata: {} });

beforeEach(() => {
  state.mem = new MemoryDb();
  state.users.clear();
  state.files.clear();
  state.revoked = [];
  user("adminA", "admin@a.jp", { facilityId: "fa", role: "admin" });
  user("staffA", "staff@a.jp", { facilityId: "fa", role: "staff" });
  user("staffB", "staff@b.jp", { facilityId: "fb", role: "staff" });
  process.env.OPERATOR_EMAILS = " Op@Example.jp , other@example.jp";
  delete process.env.RESEND_API_KEY;
  vi.unstubAllGlobals();
  // 運営者は施設に所属していなくてもよい
  user("op", "op@example.jp");
});

describe("スタッフ管理（施設の管理者）", () => {
  it("一覧は自分の施設のスタッフだけ。スタッフ権限では使えない", async () => {
    const r = await json(await staffRoute.GET(req("adminA")));
    expect(r.body.staff.map((s: { email: string }) => s.email)).toEqual(["admin@a.jp", "staff@a.jp"]);
    expect((await staffRoute.GET(req("staffA"))).status).toBe(403);
  });

  it("招待: 新しいアカウントを作って施設と権限を付ける。ほかの施設のアカウントは取らない", async () => {
    const r = await json(await staffRoute.POST(req("adminA", { email: " New@A.jp ", role: "staff" })));
    expect(r.body).toMatchObject({ email: "new@a.jp", created: true });
    expect(state.users.get(r.body.uid)!.customClaims).toEqual({ facilityId: "fa", role: "staff" });
    // 招待ではリンクを作らない（作るとメールのリンクが使えなくなるため）
    expect(r.body.link).toBeUndefined();

    const taken = await json(await staffRoute.POST(req("adminA", { email: "staff@b.jp", role: "staff" })));
    expect(taken.status).toBe(409);
    expect((await staffRoute.POST(req("adminA", { email: "not-an-email", role: "staff" }))).status).toBe(400);
    expect((await staffRoute.POST(req("adminA", { email: "x@a.jp", role: "owner" }))).status).toBe(400);
  });

  it("権限の変更と停止。自分は下げられず、ほかの施設のスタッフは触れない", async () => {
    expect((await staffOne.PATCH(req("adminA", { role: "admin" }, "PATCH"), params({ uid: "staffA" }))).status).toBe(200);
    expect(state.users.get("staffA")!.customClaims!.role).toBe("admin");

    expect((await staffOne.PATCH(req("adminA", { disabled: true }, "PATCH"), params({ uid: "staffA" }))).status).toBe(200);
    expect(state.users.get("staffA")!.disabled).toBe(true);
    expect(state.revoked).toContain("staffA");

    expect((await staffOne.PATCH(req("adminA", { role: "staff" }, "PATCH"), params({ uid: "adminA" }))).status).toBe(400);
    expect((await staffOne.PATCH(req("adminA", { disabled: true }, "PATCH"), params({ uid: "staffB" }))).status).toBe(404);
  });
});

describe("施設の追加（運営者）", () => {
  it("OPERATOR_EMAILS に入っている人だけが使え、/api/me にも運営者かどうかを返す", async () => {
    expect((await facilities.GET(req("adminA"))).status).toBe(403);
    expect((await json(await me.GET(req("op")))).body).toMatchObject({ operator: true, facilityId: "" });
    expect((await json(await me.GET(req("adminA")))).body.operator).toBe(false);
  });

  it("施設を作り、最初の管理者を招待する。ほかの施設のアカウントなら施設を作らない", async () => {
    const r = await json(await facilities.POST(req("op", { name: "さくらの家", adminEmail: "boss@sakura.jp" })));
    expect(r.status).toBe(200);
    expect(r.body.facilityId).toMatch(/^f-[0-9a-f]{10}$/);
    const admin = [...state.users.values()].find((u) => u.email === "boss@sakura.jp")!;
    expect(admin.customClaims).toEqual({ facilityId: r.body.facilityId, role: "admin" });

    const list = await json(await facilities.GET(req("op")));
    expect(list.body.facilities).toContainEqual(expect.objectContaining({ id: r.body.facilityId, name: "さくらの家", createdBy: "op@example.jp" }));

    const before = (await json(await facilities.GET(req("op")))).body.facilities.length;
    expect((await facilities.POST(req("op", { name: "別の家", adminEmail: "staff@b.jp" }))).status).toBe(409);
    expect((await json(await facilities.GET(req("op")))).body.facilities.length).toBe(before);
  });

  it("施設の一覧に管理者を出し、既存の施設に管理者を追加できる。無い施設には追加しない", async () => {
    state.mem.collection("facilities").doc("fa").setSync({ settings: { facilityName: "ひだまりの家" } });
    const before = (await json(await facilities.GET(req("op")))).body.facilities.find((f: { id: string }) => f.id === "fa");
    expect(before.admins.map((a: { email: string }) => a.email)).toEqual(["admin@a.jp"]);

    const r = await json(await facilityAdmins.POST(req("op", { email: "boss2@a.jp" }), params({ id: "fa" })));
    expect(r.body).toMatchObject({ email: "boss2@a.jp", created: true });
    const after = (await json(await facilities.GET(req("op")))).body.facilities.find((f: { id: string }) => f.id === "fa");
    expect(after.admins.map((a: { email: string }) => a.email)).toEqual(["admin@a.jp", "boss2@a.jp"]);

    expect((await facilityAdmins.POST(req("op", { email: "x@x.jp" }), params({ id: "nope" }))).status).toBe(404);
    expect((await facilityAdmins.POST(req("adminA", { email: "x@x.jp" }), params({ id: "fa" }))).status).toBe(403);
  });

  it("パスワード設定用のリンクは、自分の施設のスタッフ（運営者は指定した施設の管理者）のぶんだけ作れる", async () => {
    const mine = await json(await staffLink.POST(req("adminA", {}), params({ uid: "staffA" })));
    expect(mine.body).toMatchObject({ email: "staff@a.jp" });
    // Firebase のページではなく、このアプリのパスワード設定ページを開くリンクにする
    expect(mine.body.link).toBe("http://localhost/auth/action?mode=resetPassword&oobCode=code-for-staff%40a.jp");
    expect((await staffLink.POST(req("adminA", {}), params({ uid: "staffB" }))).status).toBe(404);
    expect((await staffLink.POST(req("staffA", {}), params({ uid: "staffA" }))).status).toBe(403);

    expect((await json(await adminLink.POST(req("op", {}), params({ id: "fa", uid: "adminA" })))).body.email).toBe("admin@a.jp");
    expect((await adminLink.POST(req("op", {}), params({ id: "fb", uid: "adminA" }))).status).toBe(404);
    expect((await adminLink.POST(req("adminA", {}), params({ id: "fa", uid: "adminA" }))).status).toBe(403);
  });

  it("施設の削除: 施設名が一致したときだけ、データ・ファイル・アンケートの記録・アカウントを消す。運営者は紐づけだけ外す", async () => {
    const fa = state.mem.collection("facilities").doc("fa");
    fa.setSync({ settings: { facilityName: "ひだまりの家" } });
    fa.collection("residents").doc("r1").setSync({ name: "山田", survey: { tokenHash: "h1" } });
    fa.collection("residents").doc("r1").collection("judgments").doc("j1").setSync({ grade: "A" });
    state.mem.collection("surveyTokens").doc("h1").setSync({ facilityId: "fa" });
    state.mem.collection("facilities").doc("fb").setSync({ settings: { facilityName: "別の家" } });
    state.files.add("facilities/fa/residents/r1/doc.pdf");
    state.files.add("facilities/fb/residents/r9/doc.pdf");
    user("op2", "other@example.jp", { facilityId: "fa", role: "admin" }); // 運営者が施設の管理者も兼ねている

    const del = (confirmName: string, token = "op") =>
      facilityOne.DELETE(req(token, { confirmName }, "DELETE"), params({ id: "fa" }));
    expect((await del("ちがう名前")).status).toBe(400);
    expect((await del("ひだまりの家", "adminA")).status).toBe(403);

    const r = await json(await del(" ひだまりの家 "));
    expect(r.body).toMatchObject({ name: "ひだまりの家", residents: 1, deletedAccounts: 2 });
    expect([...state.mem.store.keys()].filter((k) => k.startsWith("facilities/fa"))).toEqual([]);
    expect(state.mem.store.has("surveyTokens/h1")).toBe(false);
    expect([...state.files]).toEqual(["facilities/fb/residents/r9/doc.pdf"]);
    expect(state.users.has("adminA") || state.users.has("staffA")).toBe(false);
    expect(state.users.get("staffB")).toBeDefined(); // ほかの施設のアカウントは残る
    expect(state.users.get("op2")!.customClaims).toEqual({});
    expect(state.mem.store.has("facilities/fb")).toBe(true);
    expect((await del("ひだまりの家")).status).toBe(404);
  });
});

describe("メールの送信（Resend）", () => {
  type Sent = { from: string; to: string[]; subject: string; html: string; text: string };
  let sent: Sent[];
  let fail: boolean;
  beforeEach(() => {
    sent = [];
    fail = false;
    process.env.RESEND_API_KEY = "re_test";
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.resend.com/emails");
      if (fail) return new Response("bad", { status: 500 });
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ id: "m1" });
    });
  });

  it("RESEND_API_KEY が無ければ送らず、画面側で Firebase のメールを送る（mailed: client）", async () => {
    delete process.env.RESEND_API_KEY;
    const r = await json(await staffRoute.POST(req("adminA", { email: "new@a.jp", role: "staff" })));
    expect(r.body.mailed).toBe("client");
    expect((await json(await passwordReset.POST(req(null, { email: "staff@a.jp" })))).body.mailed).toBe("client");
    expect(sent).toEqual([]);
  });

  it("招待: HotaLink から、施設名入りの招待メールを送る。リンクはこのアプリのパスワード設定ページ", async () => {
    state.mem.collection("facilities").doc("fa").setSync({ settings: { facilityName: "ひだまりの家" } });
    const r = await json(await staffRoute.POST(req("adminA", { email: "new@a.jp", role: "staff" })));
    expect(r.body.mailed).toBe("server");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ from: "HotaLink <noreply@hotalink.jp>", to: ["new@a.jp"] });
    expect(sent[0].subject).toContain("ひだまりの家");
    expect(sent[0].text).toContain("http://localhost/auth/action?mode=resetPassword&oobCode=code-for-new%40a.jp");

    const op = await json(await facilities.POST(req("op", { name: "さくらの家", adminEmail: "boss@sakura.jp" })));
    expect(op.body.mailed).toBe("server");
    expect(sent[1].subject).toContain("さくらの家");
  });

  it("招待メールの再送は、自分の施設のスタッフ（運営者は指定した施設の人）だけ", async () => {
    expect((await json(await staffInvite.POST(req("adminA", {}), params({ uid: "staffA" })))).body).toEqual({ email: "staff@a.jp", mailed: "server" });
    expect((await staffInvite.POST(req("adminA", {}), params({ uid: "staffB" }))).status).toBe(404);
    expect((await staffInvite.POST(req("staffA", {}), params({ uid: "staffA" }))).status).toBe(403);
    expect((await adminInvite.POST(req("op", {}), params({ id: "fa", uid: "adminA" }))).status).toBe(200);
    expect((await adminInvite.POST(req("op", {}), params({ id: "fb", uid: "adminA" }))).status).toBe(404);
    expect((await adminInvite.POST(req("adminA", {}), params({ id: "fa", uid: "adminA" }))).status).toBe(403);
    expect(sent.map((m) => m.to[0])).toEqual(["staff@a.jp", "admin@a.jp"]);

    fail = true;
    expect((await staffInvite.POST(req("adminA", {}), params({ uid: "staffA" }))).status).toBe(502);
  });

  it("パスワードを忘れたとき: アカウントが無くても同じ返事。同じ人へは1分に1回まで", async () => {
    const ask = async (email: string) => json(await passwordReset.POST(req(null, { email })));
    expect(await ask("Staff@A.jp")).toEqual({ status: 200, body: { mailed: "server" } });
    expect(await ask("nobody@a.jp")).toEqual({ status: 200, body: { mailed: "server" } });
    expect(await ask("staff@a.jp")).toEqual({ status: 200, body: { mailed: "server" } });
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(["staff@a.jp"]);
    expect(sent[0].subject).toContain("パスワードの再設定");
    expect((await ask("not-an-email")).status).toBe(400);
  });
});

describe("パイロット施設（実証導入）", () => {
  const result = (grade: string, signal: string) => ({
    grade,
    riskScore: 40,
    categoryScores: { medical: 0, physical: 0, cognition: 0 },
    reasons: [{ category: "physical", impact: "high", text: "直近1年に3回以上転倒" }],
    gaps: [],
    wishes: [],
    documents: [],
    surveyAnswered: true,
    relation: {
      score: 50,
      signal,
      multiplier: 1,
      missing: [],
      actions: [],
      factors: [
        { source: "面談", text: "A-3 要求の水準：ケガの報告を毎回求める、特別扱いを求める", points: 20 },
        { source: "自由記述", text: "以前のケアへの不満：「山田さんのせいで骨折した」（アンケート）", points: 10 },
      ],
    },
  });
  const seed = (fid: string, name: string, pilot: boolean) => {
    state.mem.collection("facilities").doc(fid).setSync({ settings: { facilityName: name }, pilot });
    const ref = state.mem.collection("facilities").doc(fid).collection("residents").doc("r1");
    ref.setSync({
      name: "山田 花子",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
      profile: null,
      survey: null,
      latestJudgment: { id: "j1", grade: "B", riskScore: 40, at: "2026-12-02T00:00:00.000Z" },
    });
    ref.collection("judgments").doc("j1").setSync({ id: "j1", createdAt: "2026-12-02T00:00:00.000Z", result: result("B", "danger") });
  };

  it("運営者だけが印を付けられ、印のある施設だけが結果を入力でき、分析に入る（名前は出さない）", async () => {
    seed("fa", "ひだまりの家", false);
    seed("fb", "さくらの家", false);

    expect((await facilityOne.PATCH(req("adminA", { pilot: true }, "PATCH"), params({ id: "fa" }))).status).toBe(403);
    expect((await facilityOne.PATCH(req("op", { pilot: "yes" }, "PATCH"), params({ id: "fa" }))).status).toBe(400);
    expect((await facilityOne.PATCH(req("op", { pilot: true }, "PATCH"), params({ id: "nope" }))).status).toBe(404);
    expect((await facilityOne.PATCH(req("op", { pilot: true }, "PATCH"), params({ id: "fa" }))).status).toBe(200);
    const list = (await json(await facilities.GET(req("op")))).body.facilities;
    expect(list.find((f: { id: string }) => f.id === "fa").pilot).toBe(true);
    expect(list.find((f: { id: string }) => f.id === "fb").pilot).toBe(false);
    expect((await json(await me.GET(req("staffA")))).body.pilot).toBe(true);
    expect((await json(await me.GET(req("staffB")))).body.pilot).toBe(false);

    // 本契約の施設では入力できない
    const body = { outcome: { decision: "accepted", trouble: "major", troubleKinds: ["family", "bogus"] } };
    expect((await outcomeRoute.PUT(req("staffB", body, "PUT"), params({ id: "r1" }))).status).toBe(403);
    expect((await outcomeRoute.PUT(req("staffA", { outcome: { decision: "maybe" } }, "PUT"), params({ id: "r1" }))).status).toBe(400);
    const saved = await json(await outcomeRoute.PUT(req("staffA", body, "PUT"), params({ id: "r1" })));
    expect(saved.body.resident.outcome).toMatchObject({ decision: "accepted", trouble: "major", troubleKinds: ["family"], updatedBy: "staff@a.jp" });

    expect((await analysis.GET(req("adminA"))).status).toBe(403);
    const a = await json(await analysis.GET(req("op")));
    expect(a.body.facilities.map((f: { name: string }) => f.name)).toEqual(["ひだまりの家"]);
    expect(a.body.total).toMatchObject({ residents: 1, judged: 1, withOutcome: 1 });
    expect(a.body.gradeByDecision.B.accepted).toBe(1);
    expect(a.body.signalByTrouble.danger.major).toBe(1);
    expect(a.body.topRelationFactors.map((r: { text: string }) => r.text)).toEqual(
      expect.arrayContaining(["A-3 要求の水準：ケガの報告を毎回求める", "A-3 要求の水準：特別扱いを求める", "自由記述：以前のケアへの不満"]),
    );
    // 入居者の名前や自由記述の引用は運営者に渡さない
    expect(JSON.stringify(a.body)).not.toContain("山田");
  });
});
