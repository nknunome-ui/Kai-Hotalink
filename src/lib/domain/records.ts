// Firestore に保存するレコードの形（API のレスポンスとしてクライアントにも渡す）
import type { Interview } from "./interview";
import type { Outcome } from "./pilot";
import type { RelationSignal } from "./relation";
import type { SurveyAnswers } from "./survey";
import type { TextAnalysis } from "./textRisk";
import type { Evidence, FacilitySettings, Grade, JudgmentResult, ResidentProfile } from "./types";

export interface StoredDocument {
  path: string; // Storage のパス
  name: string;
  contentType: string;
  size: number;
  uploadedAt: string;
}

export interface SurveyState {
  issuedAt: string;
  expiresAt: string;
  submittedAt: string | null;
  answers: SurveyAnswers | null;
  questionIds: string[];
  pastExperienceSummary: string | null;
}

export interface Resident {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  profile: ResidentProfile | null;
  /** 施設スタッフが内容を確認・修正したか */
  profileConfirmed: boolean;
  extraction: {
    at: string;
    model: string;
    uncertain: string[];
    /** 項目ごとの根拠（古いデータには無い） */
    evidence?: Evidence[];
    /** AI が読み取った値（スタッフが直した項目を見分けるため。古いデータには無い） */
    profile?: ResidentProfile;
  } | null;
  staffNotes: string; // 病状・個人情報の追記
  interviewNotes: string; // 面談メモ
  priorFacilityNotes: string; // 前施設やケアマネからのトラブル情報
  documents: StoredDocument[];
  /** 家族面談でスタッフが入力した記録（以前のデータには無い） */
  interview: Interview | null;
  survey: SurveyState | null;
  /** 自由記述の AI 解析（判定のときに作る。以前のデータには無い） */
  textAnalysis: TextAnalysis | null;
  latestJudgment: {
    id: string;
    grade: Grade;
    riskScore: number;
    at: string;
    /** 判定2 の信号（以前の判定には無い） */
    relationSignal?: RelationSignal;
  } | null;
  /** その後の結果（パイロット施設だけが入力する。以前のデータには無い） */
  outcome?: Outcome | null;
}

export interface JudgmentRecord {
  id: string;
  createdAt: string;
  createdBy: string;
  settingsVersion: number;
  result: JudgmentResult;
  pastExperienceSummary: string | null;
}

export interface SettingsRecord {
  settings: FacilitySettings;
  version: number;
  updatedAt: string | null;
}

export interface SettingsHistoryEntry {
  version: number;
  changedAt: string;
  changedBy: string;
  settings: FacilitySettings;
}
