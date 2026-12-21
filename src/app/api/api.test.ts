// API の通しテスト。Firebase の代わりにメモリ上の DB・偽の認証・偽のストレージを使う。
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryDb } from "@/lib/server/memoryDb";

const state = vi.hoisted(() => ({ mem: null as unknown as MemoryDb, files: new Map<string, { contentType: string; size: number }>() }));

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/lib/server/firebaseAdmin", () => ({
  db: () => state.mem,
  adminAuth: () => ({
    verifyIdToken: async (token: string) => {
      const users: Record<string, object> = {
        "admin-a": { uid: "u1", email: "admin@a.jp", facilityId: "fa", role: "admin" },
        "staff-a": { uid: "u2", email: "staff@a.jp", facilityId: "fa", role: "staff" },
        "staff-b": { uid: "u3", email: "staff@b.jp", facilityId: "fb", role: "staff" },
        "no-facility": { uid: "u4", email: "x@x.jp" },
      };
      if (!users[token]) throw new Error("invalid");
      return users[token];
    },
  }),
  bucket: () => ({
    file: (path: string) => ({
      exists: async () => [state.files.has(path)],
      getMetadata: async () => [state.files.get(path)],
      download: async () => [Buffer.from("dummy")],
      delete: async () => void state.files.delete(path),
    }),
    deleteFiles: async ({ prefix }: { prefix: string }) => {
      for (const k of [...state.files.keys()]) if (k.startsWith(prefix)) state.files.delete(k);
    },
  }),
}));

const residents = await import("./residents/route");
const resident = await import("./residents/[id]/route");
const extract = await import("./residents/[id]/extract/route");
const judgeRoute = await import("./residents/[id]/judge/route");
const surveyLink = await import("./residents/[id]/survey-link/route");
const documents = await import("./residents/[id]/documents/route");
const settings = await import("./settings/route");
const history = await import("./settings/history/route");
const simulate = await import("./settings/simulate/route");
const survey = await import("./survey/[token]/route");
const logoRoute = await import("./settings/logo/route");
const textFindings = await import("./residents/[id]/text-findings/route");
const { defaultSettings } = await import("@/lib/domain/presets");

const req = (token: string | null, body?: unknown, method = body ? "POST" : "GET", url = "http://localhost/api") =>
  new Request(url, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = <T,>(p: T) => ({ params: Promise.resolve(p) }) as never;
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

beforeEach(() => {
  state.mem = new MemoryDb();
  state.files.clear();
  delete process.env.ANTHROPIC_API_KEY;
});

async function newResident(token = "admin-a", name = "山田 花子") {
  const r = await json(await residents.POST(req(token, { name })));
  expect(r.status).toBe(201);
  return r.body.resident.id as string;
}

describe("認証と施設の分離", () => {
  it("トークンなしは 401、施設未登録は 403", async () => {
    expect((await residents.GET(req(null))).status).toBe(401);
    expect((await residents.GET(req("bad"))).status).toBe(401);
    expect((await residents.GET(req("no-facility"))).status).toBe(403);
  });

  it("他施設の入居者は見えない", async () => {
    const id = await newResident("admin-a");
    expect((await resident.GET(req("staff-a"), params({ id }))).status).toBe(200);
    expect((await resident.GET(req("staff-b"), params({ id }))).status).toBe(404);
    const listB = await json(await residents.GET(req("staff-b")));
    expect(listB.body.residents).toHaveLength(0);
  });

  it("スタッフは設定を変えられない", async () => {
    const res = await settings.PUT(req("staff-a", { settings: defaultSettings("x") }, "PUT"));
    expect(res.status).toBe(403);
  });

  it("他施設のパスの資料は登録できない", async () => {
    const id = await newResident();
    const path = `facilities/fb/residents/${id}/x.pdf`;
    state.files.set(path, { contentType: "application/pdf", size: 10 });
    const res = await documents.POST(req("admin-a", { path, name: "x.pdf" }), params({ id }));
    expect(res.status).toBe(400);
  });

  it("許可されていない形式の資料は登録せず削除する", async () => {
    const id = await newResident();
    const path = `facilities/fa/residents/${id}/x.exe`;
    state.files.set(path, { contentType: "application/octet-stream", size: 10 });
    expect((await documents.POST(req("admin-a", { path }), params({ id }))).status).toBe(400);
    expect(state.files.has(path)).toBe(false);
  });
});

describe("入居判定の通しの流れ", () => {
  it("設定 → 登録 → AI読み取り → 確認 → アンケート → 判定", async () => {
    // 施設の設定（管理者）
    const s = defaultSettings("ひだまりの家");
    s.acceptance.medical.suctionOral = "day";
    s.acceptance.nurseStaffing = "day";
    const saved = await json(await settings.PUT(req("admin-a", { settings: s }, "PUT")));
    expect(saved.body.version).toBe(1);
    const h = await json(await history.GET(req("staff-a")));
    expect(h.body.history[0]).toMatchObject({ version: 1, changedBy: "admin@a.jp" });

    // 入居者を登録し、追記を保存して読み取り（APIキーなし＝ダミー）
    const id = await newResident();
    await resident.PATCH(req("staff-a", { staffNotes: "要介護3。夜間 吸引あり。転倒 2回。" }, "PATCH"), params({ id }));
    const ex = await json(await extract.POST(req("staff-a", {}), params({ id })));
    expect(ex.status).toBe(200);
    expect(ex.body.resident.profile).toMatchObject({ careLevel: 5, medical: { suctionOral: "night" }, physical: { fallsLastYear: 2 } });
    expect(ex.body.resident.profileConfirmed).toBe(false);
    // 根拠（ダミーは追記からの抜き書き）と、AI が読み取った値を残す
    expect(ex.body.resident.extraction.evidence).toContainEqual(
      expect.objectContaining({ field: "suctionOral", source: "スタッフの追記" }),
    );
    expect(ex.body.resident.extraction.profile).toEqual(ex.body.resident.profile);

    // 未確認のままでは判定できない
    expect((await judgeRoute.POST(req("staff-a", {}), params({ id }))).status).toBe(400);

    // スタッフが確認して修正（実は吸引は不要だった）
    const fixed = { ...ex.body.resident.profile, medical: { ...ex.body.resident.profile.medical, suctionOral: "none" } };
    const patched = await json(await resident.PATCH(req("staff-a", { profile: fixed }, "PATCH"), params({ id })));
    expect(patched.body.resident.profileConfirmed).toBe(true);

    // 家族面談の記録（記録者と日時はサーバーで付ける）
    const iv = await json(
      await resident.PATCH(req("staff-a", { interview: { attitudes: ["cooperative"], acuteRisk: "low", recordedBy: "偽物" } }, "PATCH"), params({ id })),
    );
    expect(iv.body.resident.interview).toMatchObject({ attitudes: ["cooperative"], acuteRisk: "low", recordedBy: "staff@a.jp" });

    // アンケートURL発行
    const link = await json(await surveyLink.POST(req("staff-a", {}), params({ id })));
    let token = link.body.url.split("/survey/")[1];
    expect(token.length).toBeGreaterThan(20);
    expect(link.body.url.startsWith("http://localhost/survey/")).toBe(true);
    // .env.example のサンプル値のままなら、アクセス中の URL を使う
    process.env.NEXT_PUBLIC_APP_URL = "https://your-app.vercel.app";
    try {
      const again = await json(await surveyLink.POST(req("staff-a", {}), params({ id })));
      expect(again.body.url.startsWith("http://localhost/survey/")).toBe(true);
      process.env.NEXT_PUBLIC_APP_URL = "https://hotalink.example.jp/";
      const third = await json(await surveyLink.POST(req("staff-a", {}), params({ id })));
      expect(third.body.url.startsWith("https://hotalink.example.jp/survey/")).toBe(true);
      token = third.body.url.split("/survey/")[1]; // 発行し直したので前の URL は無効
    } finally {
      delete process.env.NEXT_PUBLIC_APP_URL;
    }
    expect(JSON.stringify(state.mem.store)).not.toContain(token); // トークンそのものは保存しない
    const sv = await json(await survey.GET(req(null), params({ token })));
    expect(sv.body).toMatchObject({ facilityName: "ひだまりの家", residentName: "山田 花子", submitted: false });
    expect(sv.body.questions.map((q: { id: string }) => q.id)).not.toContain("q6_emergency");
    // 状態は家族側に返さない（設問 ID の f_careLevel は除き、状態のキーそのものが無いこと）
    expect(JSON.stringify(sv.body)).not.toContain('"careLevel"');
    expect(JSON.stringify(sv.body)).not.toContain('"profile"');

    // 不正な回答は弾く、正しい回答は1回だけ受け付ける
    expect((await survey.POST(req(null, { answers: { v_relation: "childNear" } }), params({ token }))).status).toBe(400);
    expect(sv.body.questions).toHaveLength(22); // 基本情報2問＋全20問
    const answers = {
      v_applicantName: "山田 太郎",
      v_contact: "090-0000-0000",
      v_relation: "childNear",
      v_visitFrequency: "weekly",
      v_familyConsult: "agreed",
      v_careLevel: "3", // ご家族は要介護1と思っている（資料では要介護3）
      v_mobility: "walk", // 転倒の心配はないと思っている（資料では転倒2回）
      v_eating: "normal",
      v_toilet: "independent",
      v_cognition: "clear",
      v_behaviors: ["calm"],
      v_caregiver: "applicant",
      v_reasons: ["exhausted", "other"],
      v_reasons_other: "仕事と介護の両立が難しくなった",
      v_selfConsent: "agreed",
      v_pastServices: "前の施設では連絡が遅かった",
      v_regularContact: "daily", // 施設は月1回 → 大きなずれ
      v_adhocContact: "special",
      v_safetyBalance: "prevention",
      v_familyRole: "partial",
      v_endOfLife: "naturalHere",
      unknownKey: "捨てられる",
    };
    // 「その他」を選んだら内容が必要
    expect((await survey.POST(req(null, { answers: { ...answers, v_reasons_other: "" } }), params({ token }))).status).toBe(400);
    expect((await survey.POST(req(null, { answers }), params({ token }))).status).toBe(200);
    expect((await survey.POST(req(null, { answers }), params({ token }))).status).toBe(409);

    // 判定
    const j = await json(await judgeRoute.POST(req("staff-a", {}), params({ id })));
    expect(j.status).toBe(200);
    const result = j.body.judgment.result;
    expect(result.grade).toBe("B");
    const gapIds = result.gaps.map((g: { questionId: string }) => g.questionId);
    expect(gapIds).toEqual(expect.arrayContaining(["v_careLevel", "v_mobility", "v_safetyBalance", "v_regularContact"]));
    expect(result.gaps.find((g: { questionId: string }) => g.questionId === "v_careLevel")).toMatchObject({ kind: "perception", level: "大" });
    expect(result.gaps.find((g: { questionId: string }) => g.questionId === "v_regularContact")).toMatchObject({ level: "大" });
    expect(result.reasons.some((r: { text: string }) => r.text.startsWith("ご家族の連絡の希望が、施設の連絡体制と大きく違う"))).toBe(true);
    expect(result.wishes).toContain("お申込み：山田 太郎（実子（ご本人と同居、または近くに住んでいる））・連絡先：090-0000-0000");
    expect(result.wishes).toContain("入居のきっかけ：自宅での介護を続けてきたが、家族の体力・仕事面で限界を感じたため、その他：仕事と介護の両立が難しくなった");
    expect(result.documents.map((d: { kind: string }) => d.kind)).toEqual(expect.arrayContaining(["fall-consent", "special-clauses"]));
    expect(j.body.judgment.settingsVersion).toBe(1);
    expect(j.body.judgment.pastExperienceSummary).toContain("連絡が遅かった");

    const detail = await json(await resident.GET(req("staff-a"), params({ id })));
    expect(detail.body.resident.latestJudgment.grade).toBe("B");
    expect(detail.body.resident.survey.answers.unknownKey).toBeUndefined();
    expect(detail.body.resident.survey.tokenHash).toBeUndefined();
    expect(detail.body.judgments).toHaveLength(1);

    // 設定の試算: 足切りを厳しくすると判定が変わる
    const strict = { ...s, acceptance: { ...s.acceptance, careLevels: { ...s.acceptance.careLevels, 5: "no", 6: "no", 7: "no" } } };
    const sim = await json(await simulate.POST(req("staff-a", { settings: strict })));
    expect(sim.body.rows[0]).toMatchObject({ before: { grade: "B" }, after: { grade: "D" } });
  });

  it("V2 では急変時の医療を看取りの設問（問19）で聞くため、医療的ケアがあっても設問は同じ", async () => {
    const id = await newResident();
    const p = { careLevel: 7, medical: { gastrostomy: true }, physical: { mobility: "bedridden" } };
    await resident.PATCH(req("staff-a", { profile: p }, "PATCH"), params({ id }));
    const link = await json(await surveyLink.POST(req("staff-a", {}), params({ id })));
    const token = link.body.url.split("/survey/")[1];
    const sv = await json(await survey.GET(req(null), params({ token })));
    const ids = sv.body.questions.map((q: { id: string }) => q.id);
    expect(ids).toContain("v_endOfLife");
    expect(ids).not.toContain("q6_emergency");
  });

  it("自由記述から所見を抜き書きしてスコアに入れ、スタッフが外すと次の判定から除く", async () => {
    const id = await newResident();
    await resident.PATCH(
      req("staff-a", { profile: { careLevel: 3 }, priorFacilityNotes: "家族は前の施設の対応が悪くて信用できないと話していた。" }, "PATCH"),
      params({ id }),
    );
    const first = await json(await judgeRoute.POST(req("staff-a", {}), params({ id })));
    const factors = first.body.judgment.result.relation.factors as { source: string; text: string }[];
    expect(factors.filter((f) => f.source === "自由記述")).toHaveLength(1);
    const detail = await json(await resident.GET(req("staff-a"), params({ id })));
    const analysis = detail.body.resident.textAnalysis;
    expect(analysis.findings[0]).toMatchObject({ kind: "blame", source: "前施設・ケアマネからの申し送り" });

    const key = `${analysis.findings[0].kind}:${analysis.findings[0].quote.slice(0, 60)}`;
    expect((await textFindings.POST(req("staff-a", { key: "nope", dismissed: true }), params({ id }))).status).toBe(404);
    expect((await textFindings.POST(req("staff-a", { key, dismissed: true }), params({ id }))).status).toBe(200);
    const second = await json(await judgeRoute.POST(req("staff-a", {}), params({ id })));
    expect(second.body.judgment.result.relation.factors.some((f: { source: string }) => f.source === "自由記述")).toBe(false);
    // 文章が変わらなければ解析し直さず、外したことを覚えている
    const again = await json(await resident.GET(req("staff-a"), params({ id })));
    expect(again.body.resident.textAnalysis.dismissed).toEqual([key]);
    // ほかの施設のスタッフは触れない
    expect((await textFindings.POST(req("staff-b", { key, dismissed: false }), params({ id }))).status).toBe(404);
  });

  it("発行済みの URL は、あとから何度でも表示できる（DB にはトークンをそのまま保存しない）", async () => {
    const id = await newResident();
    const empty = await json(await surveyLink.GET(req("staff-a"), params({ id })));
    expect(empty.body).toEqual({ url: null, reason: "まだ発行していません" });
    const issued = await json(await surveyLink.POST(req("staff-a", {}), params({ id })));
    const again = await json(await surveyLink.GET(req("staff-a"), params({ id })));
    expect(again.body.url).toBe(issued.body.url);
    const token = issued.body.url.split("/survey/")[1];
    expect(JSON.stringify(state.mem.store)).not.toContain(token);
    // ほかの施設のスタッフには出さない
    expect((await surveyLink.GET(req("staff-b"), params({ id }))).status).toBe(404);
    // 以前の形で発行したもの（暗号化したトークンが無い）は出せない
    for (const [k, v] of state.mem.store) if (k.endsWith(`/residents/${id}`)) delete (v.survey as Record<string, unknown>).tokenSealed;
    expect((await json(await surveyLink.GET(req("staff-a"), params({ id })))).body.url).toBeNull();
  });

  it("入居者の削除: 管理者だけが、名前を確かめてから、判定・アンケートの URL ごと消せる", async () => {
    const id = await newResident("admin-a", "削除 太郎");
    await resident.PATCH(req("admin-a", { profile: { careLevel: 3 } }, "PATCH"), params({ id }));
    await judgeRoute.POST(req("admin-a", {}), params({ id }));
    const token = (await json(await surveyLink.POST(req("admin-a", {}), params({ id })))).body.url.split("/survey/")[1];
    expect((await resident.DELETE(req("staff-a", { confirmName: "削除 太郎" }, "DELETE"), params({ id }))).status).toBe(403);
    expect((await resident.DELETE(req("admin-a", { confirmName: "削除" }, "DELETE"), params({ id }))).status).toBe(400);
    expect((await resident.DELETE(req("admin-a", { confirmName: " 削除 太郎 " }, "DELETE"), params({ id }))).status).toBe(200);
    expect((await resident.GET(req("admin-a"), params({ id }))).status).toBe(404);
    expect([...state.mem.store.keys()].some((k) => k.includes(`/residents/${id}`))).toBe(false);
    expect((await survey.GET(req(null), params({ token }))).status).toBe(404);
  });

  it("施設のロゴ: 管理者だけが登録でき、ご家族のアンケート画面にも届く", async () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    expect((await logoRoute.PUT(req("staff-a", { logo: png }, "PUT"))).status).toBe(403);
    expect((await logoRoute.PUT(req("admin-a", { logo: "data:image/svg+xml;base64,PHN2Zz4=" }, "PUT"))).status).toBe(400);
    expect((await logoRoute.PUT(req("admin-a", { logo: "data:image/png;base64," + "A".repeat(400_001) }, "PUT"))).status).toBe(400);
    expect((await logoRoute.PUT(req("admin-a", { logo: png }, "PUT"))).status).toBe(200);
    expect((await json(await logoRoute.GET(req("staff-a")))).body.logo).toBe(png);
    expect((await json(await logoRoute.GET(req("staff-b")))).body.logo).toBeNull(); // 他施設には出ない

    const id = await newResident("admin-a");
    const token = (await json(await surveyLink.POST(req("admin-a", {}), params({ id })))).body.url.split("/survey/")[1];
    expect((await json(await survey.GET(req(null), params({ token })))).body.facilityLogo).toBe(png);

    expect((await logoRoute.PUT(req("admin-a", { logo: null }, "PUT"))).status).toBe(200);
    expect((await json(await survey.GET(req(null), params({ token })))).body.facilityLogo).toBeNull();
  });

  it("発行し直すと古いURLは使えない・期限切れは 410", async () => {
    const id = await newResident();
    const first = (await json(await surveyLink.POST(req("staff-a", {}), params({ id })))).body.url.split("/survey/")[1];
    const second = (await json(await surveyLink.POST(req("staff-a", {}), params({ id })))).body.url.split("/survey/")[1];
    expect((await survey.GET(req(null), params({ token: first }))).status).toBe(404);
    expect((await survey.GET(req(null), params({ token: second }))).status).toBe(200);

    for (const [k, v] of state.mem.store) {
      if (k.startsWith("surveyTokens/")) v.expiresAt = new Date(Date.now() - 1000).toISOString();
    }
    expect((await survey.GET(req(null), params({ token: second }))).status).toBe(410);
  });
});
