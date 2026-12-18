import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { normalizeEvidence, normalizeProfile } from "@/lib/domain/profile";
import { HttpError } from "./http";
import {
  FINDING_IDS,
  FINDING_KINDS,
  normalizeFindings,
  type FindingKind,
  type TextFinding,
  type TextSource,
} from "@/lib/domain/textRisk";
import { MEDICAL_CARE, MEDICAL_IDS, medicalItem, type MedicalCareId } from "@/lib/domain/medical";
import {
  ACUTE_RISK_IDS,
  ACUTE_RISK_ITEMS,
  BEHAVIOR_IDS,
  BEHAVIORS,
  PROFILE_FIELDS,
  emptyProfile,
  type AcuteRiskId,
  type BehaviorId,
  type IndependenceLevel,
  type Evidence,
  type ProfileField,
  type ResidentProfile,
} from "@/lib/domain/types";

// Claude は「資料を読んで項目を拾う」「自由記述を要約する」だけを担当する。
// 点数付けと判定は lib/domain/judge.ts のルールで行う。
// ANTHROPIC_API_KEY が無いときはダミーで動く（画面の流れの確認用）。

const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }));

export interface SourceFile {
  name: string;
  contentType: string;
  data: Buffer;
}

export interface ExtractionResult {
  profile: ResidentProfile;
  /** 資料から判断できなかった項目・確認が必要な点 */
  uncertain: string[];
  /** 項目ごとの根拠（資料からの抜き書き） */
  evidence: Evidence[];
  model: string;
}

// 読み取り結果の形。structured outputs で、この形の JSON を必ず返させる。
// （Claude Sonnet 5.5 などは tool_choice でツールを強制できないため、ツールではなく出力形式で指定する）
// structured outputs の制約: すべての object に additionalProperties: false、数値の minimum/maximum は使えない。
const PROFILE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["age", "careLevel", "medical", "physical", "cognition", "risk", "behaviorNote", "summary", "uncertain", "evidence"],
  properties: {
    age: { anyOf: [{ type: "integer" }, { type: "null" }], description: "年齢。不明なら null" },
    careLevel: {
      type: "integer",
      enum: [0, 1, 2, 3, 4, 5, 6, 7],
      description: "0=自立, 1=要支援1, 2=要支援2, 3=要介護1, 4=要介護2, 5=要介護3, 6=要介護4, 7=要介護5",
    },
    medical: {
      type: "object",
      additionalProperties: false,
      required: [...MEDICAL_IDS],
      properties: Object.fromEntries(
        MEDICAL_CARE.map((m) => [
          m.id,
          m.night
            ? { type: "string", enum: ["none", "day", "night"], description: `${m.label}: none=不要, day=日中のみ必要, night=夜間（20時〜6時）も必要` }
            : { type: "string", enum: ["none", "day"], description: `${m.label}: none=不要, day=必要` },
        ]),
      ),
    },
    physical: {
      type: "object",
      additionalProperties: false,
      required: ["mobility", "fallsLastYear"],
      properties: {
        mobility: {
          type: "string",
          enum: ["independent", "supervision", "partial", "full", "bedridden"],
          description: "移動の状態: 自立/見守り/一部介助/全介助/寝たきり",
        },
        fallsLastYear: { type: "integer", description: "直近1年の転倒回数（0以上）。記載がなければ 0" },
      },
    },
    cognition: {
      type: "object",
      additionalProperties: false,
      required: ["independence", ...BEHAVIOR_IDS],
      properties: {
        independence: {
          type: "integer",
          enum: [0, 1, 2, 3, 4, 5, 6, 7],
          description: "認知症高齢者の日常生活自立度: 0=自立（認知症なし）, 1=Ⅰ, 2=Ⅱa, 3=Ⅱb, 4=Ⅲa, 5=Ⅲb, 6=Ⅳ, 7=M。資料に自立度の記載がなく症状の記述だけなら、最も近いものを選び uncertain に書く",
        },
        ...Object.fromEntries(BEHAVIORS.map((b) => [b.id, { type: "boolean", description: `${b.label}（${b.hint}）。記載がなければ false` }])),
      },
    },
    risk: {
      type: "object",
      additionalProperties: false,
      required: [...ACUTE_RISK_IDS],
      description: "急変・事故のリスク",
      properties: Object.fromEntries(
        ACUTE_RISK_ITEMS.map((r) => [r.id, { type: "boolean", description: `${r.label}（${r.hint}）。記載がなければ false` }]),
      ),
    },
    behaviorNote: {
      type: "string",
      description: "cognition の一覧にない認知・行動面の症状（帰宅願望、収集癖、飲酒・喫煙への執着など）を日本語で200字以内。なければ空文字",
    },
    summary: {
      type: "string",
      description: "主な病名、服薬、生活上の注意点などを日本語で300字以内に要約",
    },
    uncertain: {
      type: "array",
      items: { type: "string" },
      description: "資料から判断できなかった項目や、施設が面談で確認すべき点（日本語、各1文）",
    },
    evidence: {
      type: "array",
      description:
        "値を決めた根拠。資料に記載があった項目ごとに1件。記載がなく既定値（なし・0・不要など）にした項目は含めない",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["field", "quote", "source"],
        properties: {
          field: { type: "string", enum: [...PROFILE_FIELDS], description: "項目名（suctionOral などは medical の中の項目）" },
          quote: { type: "string", description: "根拠になった資料の記述を、原文のまま80字以内で抜き書き" },
          source: { type: "string", description: "資料のファイル名。スタッフの追記なら「スタッフの追記」" },
        },
      },
    },
  },
};

/** Claude API を呼ぶ。失敗したら、施設の担当者が対処できる文言の HttpError にする */
async function callClaude(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
  try {
    return await anthropic().messages.create(params);
  } catch (e) {
    console.error("Claude API error", e);
    throw new HttpError(502, claudeErrorMessage(e));
  }
}

function claudeErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "AI の応答に時間がかかりすぎました。資料を減らすか、しばらくしてからもう一度お試しください";
  if (e instanceof Anthropic.APIConnectionError) return "AI（Claude API）に接続できませんでした。しばらくしてからもう一度お試しください";
  if (!(e instanceof Anthropic.APIError)) return "AI の読み取りでエラーが起きました";
  const detail = e.message ?? "";
  switch (e.status) {
    case 401:
      return "ANTHROPIC_API_KEY が正しくありません。Anthropic Console で発行したキーを Vercel の環境変数に登録し直してください";
    case 403:
      return "この APIキーでは Claude を利用できません。Anthropic Console でキーの権限を確認してください";
    case 404:
      return `AI のモデル「${MODEL}」が見つかりません。環境変数 CLAUDE_MODEL を確認してください`;
    case 413:
      return "資料のサイズが大きすぎて AI に送れません。不要な資料を削除してください";
    case 429:
      return "AI の利用上限に達しました。少し時間をおくか、Anthropic Console の利用上限を確認してください";
    case 529:
      return "AI が混み合っています。しばらくしてからもう一度お試しください";
  }
  if (/credit balance/i.test(detail)) return "Anthropic のクレジット残高が不足しています。Anthropic Console の Billing でクレジットを追加してください";
  if (e.status === 400) return `AI が資料を読み取れませんでした（${detail.slice(0, 200)}）`;
  return `AI の読み取りでエラーが起きました（${e.status ?? "不明"}）`;
}

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

function toBlocks(files: SourceFile[]): Anthropic.ContentBlockParam[] {
  const blocks: Anthropic.ContentBlockParam[] = [];
  for (const f of files) {
    const data = f.data.toString("base64");
    if (f.contentType === "application/pdf") {
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data }, title: f.name });
    } else if ((IMAGE_TYPES as readonly string[]).includes(f.contentType)) {
      blocks.push({ type: "text", text: `【資料：${f.name}】` });
      blocks.push({
        type: "image",
        source: { type: "base64", media_type: f.contentType as (typeof IMAGE_TYPES)[number], data },
      });
    } else if (f.contentType.startsWith("text/")) {
      blocks.push({ type: "text", text: `【資料：${f.name}】\n${f.data.toString("utf8").slice(0, 50000)}` });
    }
  }
  return blocks;
}

export async function extractProfile(files: SourceFile[], staffNotes: string): Promise<ExtractionResult> {
  if (!aiEnabled()) return mockExtract(staffNotes);

  const res = await callClaude({
    model: MODEL,
    // 思考（adaptive thinking）の分も含むため余裕を持たせる
    max_tokens: 16000,
    system:
      "あなたは介護施設の入居相談員を補助するアシスタントです。主治医意見書・ケアプラン・看護サマリーなどの資料から、入居希望者の状態を項目ごとに正確に読み取ってください。資料に書かれていないことは推測せず、該当なし（false / none / 0）にしたうえで、確認が必要なら uncertain に書いてください。値を決めた項目には、根拠になった記述を原文のまま evidence に抜き書きしてください（要約や言い換えはしない）。結果は指定された JSON の形式で返してください。",
    output_config: { effort: "medium", format: { type: "json_schema", schema: PROFILE_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          ...toBlocks(files),
          {
            type: "text",
            text: `以下は施設スタッフの追記です（資料と食い違う場合はスタッフの追記を優先）。\n${staffNotes || "（追記なし）"}`,
          },
        ],
      },
    ],
  });

  if (res.stop_reason === "refusal") throw new HttpError(502, "AI がこの資料の読み取りを断りました。資料の内容を確認してください");
  if (res.stop_reason === "max_tokens") throw new HttpError(502, "資料が多すぎて AI が読み取りきれませんでした。資料を減らしてもう一度お試しください");
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(text) as Record<string, unknown>;
  } catch {
    console.error("Claude returned non-JSON", text.slice(0, 500));
    throw new HttpError(502, "AI の読み取り結果を解釈できませんでした。もう一度お試しください");
  }
  const uncertain = Array.isArray(input.uncertain)
    ? input.uncertain.filter((x): x is string => typeof x === "string").slice(0, 20)
    : [];
  return { profile: normalizeProfile(input), uncertain, evidence: normalizeEvidence(input.evidence), model: MODEL };
}

/** 家族の自由記述（過去に困ったこと）を、施設が読める短い要約にする */
export async function summarizePastExperience(text: string): Promise<string> {
  const t = text.trim();
  if (!t) return "";
  if (!aiEnabled()) return t.slice(0, 300);
  const res = await callClaude({
    model: MODEL,
    // 思考の分も含むため、要約の長さより多めにとる
    max_tokens: 4000,
    output_config: { effort: "low" },
    system:
      "介護施設の相談員向けに、入居希望者の家族がアンケートに書いた自由記述（入居を考えた理由、これまで困ったこと、施設への要望など）を要約します。家族を評価・ラベル付けする言葉（クレーマー、要注意など）は使わず、事実と家族が望んでいることを中立的に、日本語で2〜3文にまとめてください。",
    messages: [{ role: "user", content: t.slice(0, 2000) }],
  });
  const block = res.content.find((b): b is Anthropic.TextBlock => b.type === "text");
  return block?.text.trim() ?? "";
}

// ---------- 自由記述の解析（判定2 カスハラ予測スコアの材料） ----------

const FINDINGS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["findings"],
  properties: {
    findings: {
      type: "array",
      description: "見つかった所見。当てはまるものがなければ空の配列",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "strength", "quote", "source"],
        properties: {
          kind: {
            type: "string",
            enum: [...FINDING_IDS],
            description: FINDING_KINDS.map((k) => `${k.id}=${k.label}（${k.hint}）`).join(" / "),
          },
          strength: { type: "integer", enum: [1, 2, 3], description: "1=弱い・どちらとも取れる 2=はっきり書かれている 3=強い・繰り返し書かれている" },
          quote: { type: "string", description: "根拠になった記述を原文のまま60字以内で抜き書き（要約や言い換えはしない）" },
          source: { type: "string", description: "抜き書きした記録の名前（【】の中の名前をそのまま）" },
        },
      },
    },
  },
};

/** 自由記述から、関係づくりで気をつける点（所見）を根拠つきで抜き書きする。点数は付けない */
export async function analyzeFreeText(sources: TextSource[]): Promise<{ findings: TextFinding[]; model: string }> {
  const filled = sources.filter((s) => s.text.trim());
  if (filled.length === 0) return { findings: [], model: aiEnabled() ? MODEL : "mock" };
  if (!aiEnabled()) return { findings: mockFindings(filled), model: "mock" };
  const res = await callClaude({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: "low", format: { type: "json_schema", schema: FINDINGS_SCHEMA } },
    system:
      "介護施設の入居相談員を補助するアシスタントです。入居希望者のご家族がアンケートに書いた文章や、スタッフの面談記録・申し送りの自由記述を読み、入居後の関係づくりで施設が気をつけるべき点（所見）を、指定の種類から選んで抜き書きします。書かれていることだけを根拠にし、推測で所見を作らないでください。ご家族を評価・ラベル付けする言葉（クレーマー、要注意など）は使いません。介護の苦労や不安を率直に書いているだけのものは所見にしません。同じ種類で同じことを指す記述が複数の記録にあれば、いちばんはっきりした1つだけを抜き書きします。根拠は原文のまま抜き書きしてください。",
    messages: [
      {
        role: "user",
        content: filled.map((s) => `【${s.source}】\n${s.text.slice(0, 3000)}`).join("\n\n"),
      },
    ],
  });
  if (res.stop_reason === "refusal") throw new HttpError(502, "AI が自由記述の解析を断りました。内容を確認してください");
  const text = res.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    const input = JSON.parse(text) as { findings?: unknown };
    return { findings: normalizeFindings(input.findings, filled), model: MODEL };
  } catch {
    console.error("Claude returned non-JSON (findings)", text.slice(0, 500));
    throw new HttpError(502, "AI の解析結果を解釈できませんでした。もう一度お試しください");
  }
}

/** AI 未設定のときの解析（キーワードで所見を拾う） */
const MOCK_FINDING_WORDS: [FindingKind, string[]][] = [
  ["aggressive", ["ふざけるな", "許せない", "訴える", "責任を取れ"]],
  ["blame", ["対応が悪", "のせいで", "信用できない", "不満"]],
  ["excessive", ["毎日連絡", "すぐに電話", "特別に", "必ず報告"]],
  ["zeroRisk", ["絶対に", "転ばせない", "ケガをさせない", "事故は困る"]],
  ["familyConflict", ["兄が反対", "姉が反対", "意見が分かれ", "揉めて"]],
  ["money", ["費用が心配", "払えるか", "滞納", "通帳"]],
  ["selfRefusal", ["本人は嫌がって", "本人には言っていない", "帰りたい"]],
  ["careRisk", ["転倒して骨折", "誤嚥", "抜いてしまう", "暴力"]],
];

function mockFindings(sources: TextSource[]): TextFinding[] {
  const raw: unknown[] = [];
  for (const s of sources) {
    const sentences = s.text.split(/(?<=[。\n！？])/).map((x) => x.trim()).filter(Boolean);
    for (const [kind, words] of MOCK_FINDING_WORDS) {
      const quote = sentences.find((x) => words.some((w) => x.includes(w)));
      if (quote) raw.push({ kind, strength: 2, quote: quote.slice(0, 60), source: s.source });
    }
  }
  return normalizeFindings(raw, sources);
}

// ---------- ダミー（APIキー未設定時） ----------

const MOCK_MEDICAL_WORDS: [MedicalCareId, string[]][] = [
  ["suctionTracheal", ["カニューレ", "気管内吸引"]],
  ["suctionOral", ["吸引"]],
  ["tppv", ["TPPV", "気管切開型"]],
  ["nppv", ["NPPV", "人工呼吸器"]],
  ["tracheostomy", ["気管切開"]],
  ["oxygen", ["酸素"]],
  ["tubeGastric", ["胃ろう", "胃瘻"]],
  ["tubeEnteric", ["腸ろう", "腸瘻"]],
  ["tubeNasal", ["経鼻"]],
  ["ivh", ["IVH", "中心静脈"]],
  ["infusion", ["点滴"]],
  ["urinaryCatheter", ["カテーテル", "バルーン"]],
  ["stoma", ["ストーマ", "人工肛門"]],
  ["urostomy", ["人工膀胱"]],
  ["disimpaction", ["摘便", "浣腸"]],
  ["insulin", ["インスリン"]],
  ["glucose", ["血糖"]],
  ["pressureUlcer", ["褥瘡"]],
  ["hemodialysis", ["人工透析", "血液透析"]],
  ["capd", ["腹膜透析", "CAPD"]],
  ["cancerPain", ["麻薬", "がん性疼痛"]],
  ["infection", ["MRSA", "結核", "疥癬"]],
  ["pacemaker", ["ペースメーカー"]],
  ["terminalCare", ["看取り", "ターミナル"]],
  ["intractable", ["ALS", "難病"]],
];

function mockExtract(notes: string): ExtractionResult {
  const p = emptyProfile();
  const evidence: Evidence[] = [];
  // 見つけたキーワードを含む一文を根拠として抜き書きする
  const sentences = notes.split(/(?<=[。\n])/).map((x) => x.trim()).filter(Boolean);
  const cite = (field: ProfileField, word: string) => {
    const quote = sentences.find((x) => x.includes(word));
    if (!quote || evidence.some((e) => e.field === field)) return;
    evidence.push({ field, quote, source: "スタッフの追記" });
  };
  const has = (...words: string[]) => words.some((w) => notes.includes(w));
  const care = notes.match(/要介護\s*([1-5１-５])/);
  if (care) p.careLevel = (Number(care[1].replace(/[１-５]/, (d) => String("１２３４５".indexOf(d) + 1))) + 2) as ResidentProfile["careLevel"];
  else if (has("要支援2", "要支援２")) p.careLevel = 2;
  else if (has("要支援")) p.careLevel = 1;
  // 医療的ケア: キーワードを含む文があれば必要とし、その文に「夜間」があれば夜間も必要とする
  for (const [id, words] of MOCK_MEDICAL_WORDS) {
    const sentence = sentences.find((x) => words.some((w) => x.includes(w)));
    if (!sentence) continue;
    p.medical[id] = medicalItem(id).night && sentence.includes("夜間") ? "night" : "day";
    cite(id, words.find((w) => sentence.includes(w))!);
  }
  if (has("寝たきり")) p.physical.mobility = "bedridden";
  else if (has("全介助")) p.physical.mobility = "full";
  else if (has("一部介助")) p.physical.mobility = "partial";
  else if (has("見守り")) p.physical.mobility = "supervision";
  const falls = notes.match(/転倒[^0-9０-９]{0,6}([0-9０-９]+)\s*回/);
  if (falls) p.physical.fallsLastYear = Number(falls[1].replace(/[０-９]/g, (d) => String("０１２３４５６７８９".indexOf(d))));
  const level = notes.match(/自立度\s*(Ⅰ|I|Ⅱa|IIa|Ⅱb|IIb|Ⅲa|IIIa|Ⅲb|IIIb|Ⅳ|IV|M)/);
  const LEVELS: Record<string, IndependenceLevel> = { Ⅰ: 1, I: 1, Ⅱa: 2, IIa: 2, Ⅱb: 3, IIb: 3, Ⅲa: 4, IIIa: 4, Ⅲb: 5, IIIb: 5, Ⅳ: 6, IV: 6, M: 7 };
  if (level) p.cognition.independence = LEVELS[level[1]];
  else if (has("認知症")) p.cognition.independence = has("重度") ? 6 : has("中等度") ? 4 : 2;
  const BEHAVIOR_WORDS: [BehaviorId, string[]][] = [
    ["wandering", ["徘徊"]],
    ["aggression", ["暴言", "威圧", "怒鳴"]],
    ["violence", ["暴力", "叩く", "蹴る", "噛む"]],
    ["careRefusal", ["拒否"]],
    ["nightDisturbance", ["昼夜逆転", "不穏"]],
    ["uncleanBehavior", ["弄便", "不潔行為"]],
    ["delusion", ["妄想"]],
    ["dangerousBehavior", ["異食", "自傷", "自己抜去"]],
    ["frequentCalls", ["ナースコール", "付き添い"]],
    ["sexualHarassment", ["セクハラ", "性的"]],
    ["interference", ["干渉", "他の入居者", "他入居者"]],
  ];
  for (const [id, words] of BEHAVIOR_WORDS) p.cognition[id] = has(...words);
  const RISK_WORDS: [AcuteRiskId, string[]][] = [
    ["aspiration", ["誤嚥", "むせ"]],
    ["recurrentFever", ["発熱"]],
    ["recentHospitalization", ["入院", "救急搬送"]],
    ["unstableCondition", ["心不全", "発作"]],
    ["fractureHistory", ["骨折", "骨粗しょう症"]],
    ["anticoagulant", ["抗凝固", "ワーファリン", "血液をサラサラ"]],
  ];
  for (const [id, words] of RISK_WORDS) p.risk[id] = has(...words);
  const KEYWORDS: [ProfileField, string[]][] = [
    ["careLevel", ["要介護", "要支援"]],
    ["mobility", ["寝たきり", "全介助", "一部介助", "見守り"]],
    ["fallsLastYear", ["転倒"]],
    ["independence", ["自立度", "認知症"]],
    ...BEHAVIOR_WORDS,
    ...RISK_WORDS,
  ];
  for (const [field, words] of KEYWORDS) for (const w of words) cite(field, w);
  p.summary = "（AI 未設定のためダミーの読み取りです。スタッフの追記からキーワードで推定しました）";
  return {
    profile: p,
    uncertain: ["ANTHROPIC_API_KEY を設定すると、アップロードした資料を Claude が読み取ります"],
    evidence,
    model: "mock",
  };
}
