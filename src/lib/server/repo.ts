import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { defaultSettings, sanitizeAcceptance, upgradeWeights } from "@/lib/domain/presets";
import type { Outcome, PilotFacilityInput } from "@/lib/domain/pilot";
import { normalizeEvidence, normalizeProfile } from "@/lib/domain/profile";
import type {
  JudgmentRecord,
  Resident,
  SettingsHistoryEntry,
  SettingsRecord,
  StoredDocument,
  SurveyState,
} from "@/lib/domain/records";
import type { SurveyAnswers } from "@/lib/domain/survey";
import type { TextAnalysis } from "@/lib/domain/textRisk";
import { CARE_LEVEL_LABELS, type FacilitySettings, type JudgmentResult } from "@/lib/domain/types";
import { bucket, db } from "./firebaseAdmin";
import { HttpError, type Staff } from "./http";
import { seal, unseal } from "./sealed";

// データは施設ごとに facilities/{facilityId} の下に分けて保存する。
// すべての読み書きはこのサーバー経由で行い、施設IDは認証トークンから取る。

const facility = (fid: string) => db().collection("facilities").doc(fid);
const residents = (fid: string) => facility(fid).collection("residents");
const now = () => new Date().toISOString();
const SURVEY_DAYS = 14;

type StoredResident = Omit<Resident, "id" | "survey"> & {
  /** tokenSealed: URL を画面に出し直すための、暗号化したトークン（以前に発行したものには無い） */
  survey: (SurveyState & { tokenHash: string; tokenSealed?: string }) | null;
};

function toResident(id: string, data: StoredResident): Resident {
  const { survey, ...rest } = data;
  let publicSurvey: SurveyState | null = null;
  if (survey) {
    const { tokenHash: _omit, tokenSealed: _sealed, ...s } = survey;
    void _omit;
    void _sealed;
    publicSurvey = s;
  }
  // 入居者の状態は、以前の形（医療的ケアの項目が少ない形）で保存されていても新しい形に読み替える
  const profile = rest.profile ? normalizeProfile(rest.profile) : null;
  const extraction = rest.extraction
    ? {
        ...rest.extraction,
        evidence: normalizeEvidence(rest.extraction.evidence),
        profile: rest.extraction.profile ? normalizeProfile(rest.extraction.profile) : undefined,
      }
    : null;
  return {
    id,
    ...rest,
    profile,
    extraction,
    interview: rest.interview ?? null,
    textAnalysis: rest.textAnalysis ?? null,
    outcome: rest.outcome ?? null,
    survey: publicSurvey,
  };
}

// ---------- 設定 ----------

// ---------- パイロット施設（実証導入） ----------
// 運営者が施設ごとに印を付ける。印のある施設だけ「その後の結果」を入力でき、運営者の分析に入る。

export async function isPilot(fid: string): Promise<boolean> {
  const snap = await facility(fid).get();
  return (snap.data() as { pilot?: unknown } | undefined)?.pilot === true;
}

export async function setPilot(fid: string, pilot: boolean): Promise<void> {
  const snap = await facility(fid).get();
  if (!snap.exists) throw new HttpError(404, "施設が見つかりません");
  await facility(fid).set({ pilot }, { merge: true });
}

/** その後の結果を保存する（判定の内容は変わらないので、更新日時は変えない） */
export async function setOutcome(fid: string, rid: string, outcome: Outcome | null): Promise<Resident> {
  await getStored(fid, rid);
  await residents(fid).doc(rid).update({ outcome });
  return getResident(fid, rid);
}

/** 運営者向けの分析の材料。名前・資料・自由記述は持ち出さない */
export async function pilotData(): Promise<PilotFacilityInput[]> {
  // 施設の数は多くないので、全部読んでから印のあるものに絞る
  const snap = await db().collection("facilities").get();
  const pilots = snap.docs.filter((d) => (d.data() as { pilot?: unknown }).pilot === true);
  return Promise.all(
    pilots.map(async (d) => {
      const name = (d.data() as { settings?: { facilityName?: string } }).settings?.facilityName || d.id;
      const rs = await residents(d.id).orderBy("updatedAt", "desc").limit(300).get();
      const list = await Promise.all(
        rs.docs.map(async (r) => {
          const data = r.data() as StoredResident;
          const profile = data.profile ? normalizeProfile(data.profile) : null;
          let judgment: PilotFacilityInput["residents"][number]["judgment"] = null;
          if (data.latestJudgment) {
            const j = await residents(d.id).doc(r.id).collection("judgments").doc(data.latestJudgment.id).get();
            if (j.exists) {
              const rec = j.data() as JudgmentRecord;
              judgment = { at: rec.createdAt, result: rec.result };
            }
          }
          return {
            age: profile?.age ?? null,
            careLevel: profile ? CARE_LEVEL_LABELS[profile.careLevel] : null,
            createdAt: data.createdAt,
            surveyAnswered: Boolean(data.survey?.submittedAt),
            judgment,
            outcome: data.outcome ?? null,
          };
        }),
      );
      return { id: d.id, name, residents: list };
    }),
  );
}

// ---------- 施設のロゴ ----------
// 家族アンケートの画面・印刷用の案内・QR コードの真ん中に出す。小さく縮めた画像（data URL）を施設の記録に持つ。

const LOGO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const LOGO_MAX_CHARS = 400_000; // 約 300KB

export async function getLogo(fid: string): Promise<string | null> {
  const data = (await facility(fid).get()).data() as { logo?: unknown } | undefined;
  return typeof data?.logo === "string" ? data.logo : null;
}

export async function setLogo(fid: string, logo: string | null): Promise<void> {
  if (logo !== null && (!LOGO_PATTERN.test(logo) || logo.length > LOGO_MAX_CHARS)) {
    throw new HttpError(400, "ロゴは PNG・JPEG・WebP の画像で、300KB 以下にしてください");
  }
  await facility(fid).set({ logo }, { merge: true });
}

export async function getSettings(fid: string): Promise<SettingsRecord> {
  const snap = await facility(fid).get();
  const data = snap.data();
  if (!data?.settings) return { settings: defaultSettings(), version: 0, updatedAt: null };
  return {
    // 以前の形で保存された受け入れ範囲も、ここで新しい形に読み替える
    settings: {
      ...defaultSettings(),
      ...data.settings,
      acceptance: data.settings.acceptance ? sanitizeAcceptance(data.settings.acceptance) : defaultSettings().acceptance,
      weights: upgradeWeights(data.settings.weights) ?? defaultSettings().weights,
    },
    version: data.settingsVersion ?? 0,
    updatedAt: data.updatedAt ?? null,
  };
}

export async function saveSettings(staff: Staff, settings: FacilitySettings): Promise<SettingsRecord> {
  const ref = facility(staff.facilityId);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const version = (snap.data()?.settingsVersion ?? 0) + 1;
    const at = now();
    tx.set(ref, { settings, settingsVersion: version, updatedAt: at }, { merge: true });
    const entry: SettingsHistoryEntry = {
      version,
      changedAt: at,
      changedBy: staff.email ?? staff.uid,
      settings,
    };
    tx.set(ref.collection("settingsHistory").doc(String(version).padStart(6, "0")), entry);
    return { settings, version, updatedAt: at };
  });
}

export async function settingsHistory(fid: string, limit = 20): Promise<SettingsHistoryEntry[]> {
  const snap = await facility(fid).collection("settingsHistory").orderBy("version", "desc").limit(limit).get();
  return snap.docs.map((d) => d.data() as SettingsHistoryEntry);
}

// ---------- 入居者 ----------

export async function listResidents(fid: string): Promise<Resident[]> {
  const snap = await residents(fid).orderBy("updatedAt", "desc").limit(200).get();
  return snap.docs.map((d) => toResident(d.id, d.data() as StoredResident));
}

export async function createResident(fid: string, name: string): Promise<Resident> {
  const at = now();
  const data: StoredResident = {
    name,
    createdAt: at,
    updatedAt: at,
    profile: null,
    profileConfirmed: false,
    extraction: null,
    staffNotes: "",
    interviewNotes: "",
    priorFacilityNotes: "",
    documents: [],
    interview: null,
    survey: null,
    textAnalysis: null,
    latestJudgment: null,
  };
  const ref = await residents(fid).add(data);
  return toResident(ref.id, data);
}

async function getStored(fid: string, rid: string): Promise<StoredResident> {
  if (!/^[A-Za-z0-9]{1,64}$/.test(rid)) throw new HttpError(404, "入居者が見つかりません");
  const snap = await residents(fid).doc(rid).get();
  if (!snap.exists) throw new HttpError(404, "入居者が見つかりません");
  return snap.data() as StoredResident;
}

export async function getResident(fid: string, rid: string): Promise<Resident> {
  return toResident(rid, await getStored(fid, rid));
}

type ResidentPatch = Partial<
  Pick<
    StoredResident,
    | "name"
    | "profile"
    | "profileConfirmed"
    | "extraction"
    | "staffNotes"
    | "interviewNotes"
    | "interview"
    | "priorFacilityNotes"
    | "latestJudgment"
    | "textAnalysis"
  >
>;

export async function updateResident(fid: string, rid: string, patch: ResidentPatch): Promise<Resident> {
  await getStored(fid, rid);
  await residents(fid).doc(rid).update({ ...patch, updatedAt: now() });
  return getResident(fid, rid);
}

/** 自由記述の解析結果を保存する（入居者の情報は変わらないので、更新日時は変えない） */
export async function setTextAnalysis(fid: string, rid: string, analysis: TextAnalysis): Promise<void> {
  await getStored(fid, rid);
  await residents(fid).doc(rid).update({ textAnalysis: analysis });
}

/**
 * 入居者を削除する（元に戻せない）。判定の記録・資料ファイル・アンケートの URL もまとめて消す。
 */
export async function deleteResident(fid: string, rid: string): Promise<void> {
  const stored = await getStored(fid, rid);
  if (stored.survey?.tokenHash) await db().collection("surveyTokens").doc(stored.survey.tokenHash).delete();
  await bucket().deleteFiles({ prefix: `facilities/${fid}/residents/${rid}/` });
  await db().recursiveDelete(residents(fid).doc(rid));
}

export async function addDocument(fid: string, rid: string, doc: StoredDocument): Promise<Resident> {
  const ref = residents(fid).doc(rid);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, "入居者が見つかりません");
    const docs = ((snap.data() as StoredResident).documents ?? []).filter((d) => d.path !== doc.path);
    if (docs.length >= 20) throw new HttpError(400, "資料は1人あたり20件までです");
    tx.update(ref, { documents: [...docs, doc], updatedAt: now() });
  });
  return getResident(fid, rid);
}

export async function removeDocument(fid: string, rid: string, path: string): Promise<Resident> {
  const stored = await getStored(fid, rid);
  await residents(fid)
    .doc(rid)
    .update({ documents: stored.documents.filter((d) => d.path !== path), updatedAt: now() });
  return getResident(fid, rid);
}

// ---------- 家族アンケート ----------

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** 推測できないトークンを発行する。DB には照合用のハッシュと、画面に出し直すための暗号化したトークンを保存する。 */
export async function issueSurveyToken(fid: string, rid: string, questionIds: string[]): Promise<string> {
  const stored = await getStored(fid, rid);
  const token = randomBytes(24).toString("base64url");
  const tokenHash = hashToken(token);
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + SURVEY_DAYS * 24 * 3600 * 1000);
  const batch = db().batch();
  if (stored.survey?.tokenHash) batch.delete(db().collection("surveyTokens").doc(stored.survey.tokenHash));
  batch.set(db().collection("surveyTokens").doc(tokenHash), {
    facilityId: fid,
    residentId: rid,
    expiresAt: expiresAt.toISOString(),
  });
  const survey: StoredResident["survey"] = {
    tokenHash,
    tokenSealed: seal(token),
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    submittedAt: null,
    answers: null,
    questionIds,
    pastExperienceSummary: null,
  };
  // updatedAt を issuedAt と揃え、「URL を送っただけ」で判定が古くなった扱いにしない（progress.ts）
  batch.update(residents(fid).doc(rid), { survey, updatedAt: survey.issuedAt });
  await batch.commit();
  return token;
}

/**
 * 発行済みのアンケートのトークン（URL を出し直すため）。
 * 回答済み・期限切れ・以前の形で発行したもの（暗号化したトークンが無い）は null。
 */
export async function currentSurveyToken(fid: string, rid: string): Promise<{ token: string | null; reason?: string }> {
  const s = (await getStored(fid, rid)).survey;
  if (!s) return { token: null, reason: "まだ発行していません" };
  if (s.submittedAt) return { token: null, reason: "回答済みです" };
  if (new Date(s.expiresAt) < new Date()) return { token: null, reason: "有効期限が切れています。発行し直してください" };
  const token = s.tokenSealed ? unseal(s.tokenSealed) : null;
  if (!token) return { token: null, reason: "以前に発行したURLは再表示できません。必要なら発行し直してください" };
  return { token };
}

export interface SurveyContext {
  facilityId: string;
  residentId: string;
  resident: StoredResident;
  settings: FacilitySettings;
}

export async function findSurvey(token: string): Promise<SurveyContext> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new HttpError(404, "このURLは無効です");
  const tokenHash = hashToken(token);
  const snap = await db().collection("surveyTokens").doc(tokenHash).get();
  const t = snap.data();
  if (!t) throw new HttpError(404, "このURLは無効です。施設にお問い合わせください");
  if (new Date(t.expiresAt) < new Date()) {
    throw new HttpError(410, "このURLの有効期限が切れました。施設にお問い合わせください");
  }
  const resident = await getStored(t.facilityId, t.residentId);
  if (resident.survey?.tokenHash !== tokenHash) throw new HttpError(404, "このURLは無効です");
  const { settings } = await getSettings(t.facilityId);
  return { facilityId: t.facilityId, residentId: t.residentId, resident, settings };
}

export async function submitSurvey(ctx: SurveyContext, answers: SurveyAnswers): Promise<void> {
  const ref = residents(ctx.facilityId).doc(ctx.residentId);
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const survey = (snap.data() as StoredResident).survey;
    if (!survey || survey.tokenHash !== ctx.resident.survey?.tokenHash) throw new HttpError(404, "このURLは無効です");
    if (survey.submittedAt) throw new HttpError(409, "このアンケートは回答済みです");
    tx.update(ref, {
      "survey.answers": answers,
      "survey.submittedAt": now(),
      "survey.pastExperienceSummary": null,
      updatedAt: now(),
    });
  });
}

export async function setPastExperienceSummary(fid: string, rid: string, summary: string) {
  await residents(fid).doc(rid).update({ "survey.pastExperienceSummary": summary });
}

// ---------- 判定 ----------

export async function saveJudgment(
  staff: Staff,
  rid: string,
  result: JudgmentResult,
  settingsVersion: number,
  pastExperienceSummary: string | null,
): Promise<JudgmentRecord> {
  const ref = residents(staff.facilityId).doc(rid).collection("judgments").doc();
  const record: JudgmentRecord = {
    id: ref.id,
    createdAt: now(),
    createdBy: staff.email ?? staff.uid,
    settingsVersion,
    result,
    pastExperienceSummary,
  };
  const batch = db().batch();
  batch.set(ref, record);
  batch.update(residents(staff.facilityId).doc(rid), {
    latestJudgment: {
      id: ref.id,
      grade: result.grade,
      riskScore: result.riskScore,
      at: record.createdAt,
      ...(result.relation ? { relationSignal: result.relation.signal } : {}),
    },
    updatedAt: record.createdAt,
  });
  await batch.commit();
  return record;
}

export async function listJudgments(fid: string, rid: string, limit = 10): Promise<JudgmentRecord[]> {
  const snap = await residents(fid).doc(rid).collection("judgments").orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => d.data() as JudgmentRecord);
}

/** 設定変更の試算用: 状態が登録済みの入居者を返す */
export async function residentsForSimulation(
  fid: string,
  limit = 30,
): Promise<Array<StoredResident & { id: string }>> {
  const snap = await residents(fid).orderBy("updatedAt", "desc").limit(limit).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as StoredResident) }))
    .filter((r) => r.profile !== null);
}
