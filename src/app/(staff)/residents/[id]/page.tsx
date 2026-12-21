"use client";
import { ref, uploadBytes } from "firebase/storage";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { JudgmentReport, JudgmentSummary } from "@/components/JudgmentPanel";
import { ProfileForm } from "@/components/ProfileForm";
import { SurveySheetButton } from "@/components/SurveySheet";
import { OutcomeCard } from "@/components/OutcomeCard";
import { SurveyQr } from "@/components/SurveyQr";
import { useFacilityLogo } from "@/lib/client/facilityLogo";
import { Button, Check, Field, Input, Notice, Step, StepBadge, Textarea, cx } from "@/components/ui";
import { useAuth } from "@/lib/client/auth";
import { clientStorage, storageErrorMessage } from "@/lib/client/firebase";
import {
  CONSENTS,
  ATTITUDES,
  BPSD_ITEMS,
  DEMAND_LEVELS,
  emptyInterview,
  FAMILY_RELATIONS,
  interviewChecklist,
  LEAVE_REASONS,
} from "@/lib/domain/interview";
import { STEP_LABELS, progressOf, type Progress, type StepKey } from "@/lib/domain/progress";
import type { JudgmentRecord, Resident } from "@/lib/domain/records";
import { labelOf, type SurveyQuestion } from "@/lib/domain/survey";
import { findingKey, findingLabel, groupFindings, STRENGTH_LABELS } from "@/lib/domain/textRisk";
import { BEHAVIORS, emptyProfile, type ResidentProfile } from "@/lib/domain/types";

interface Detail {
  resident: Resident;
  judgments: JudgmentRecord[];
  questions: SurveyQuestion[];
}

const ALLOWED = ["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain"];
const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(n / 1024)}KB`);

export default function ResidentPage() {
  const { id } = useParams<{ id: string }>();
  const { api, me } = useAuth();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    api<Detail>(`/api/residents/${id}`)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "読み込めませんでした"));
  }, [api, id, tick]);

  if (error && !data) return <Notice tone="alert">{error}</Notice>;
  if (!data || !me) return <p className="text-mute">読み込み中…</p>;
  const r = data.resident;
  const progress = progressOf(r);

  const latest = data.judgments[0];

  return (
    <div>
      {/* 印刷するときは判定レポートだけを出す */}
      <div className="print:hidden">
        <Link href="/residents" className="text-[13px] text-ink-soft hover:text-ink">
          ← 入居者の一覧に戻る
        </Link>
        <h1 className="mt-1 mb-4 text-[26px] font-bold">{r.name} 様</h1>
        <ProgressBar progress={progress} />

        <div className="grid gap-x-8 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div>
            <DocumentsStep resident={r} facilityId={me.facilityId} progress={progress} onChange={load} />
            <ProfileStep key={r.extraction?.at ?? "manual"} resident={r} progress={progress} onChange={load} />
            <InterviewStep key={r.interview?.recordedAt ?? "new"} resident={r} progress={progress} onChange={load} />
            <SurveyStep resident={r} questions={data.questions} progress={progress} onChange={load} />
            {me.pilot && latest && <OutcomeCard key={r.outcome?.updatedAt ?? "new"} resident={r} onChange={load} />}
            {me.role === "admin" && <DeleteResident resident={r} />}
          </div>
          <JudgeStep resident={r} judgments={data.judgments} progress={progress} onChange={load} />
        </div>
      </div>
      {latest && <JudgmentReport record={latest} residentName={r.name} />}
    </div>
  );
}

/** 入居者の削除（施設の管理者のみ）。元に戻せないので、名前を入力してから消す */
function DeleteResident({ resident }: { resident: Resident }) {
  const { api } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = name.trim() === resident.name.trim();

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (!matches) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/residents/${resident.id}`, { method: "DELETE", body: JSON.stringify({ confirmName: name }) });
      router.replace("/residents");
    } catch (e) {
      setError(e instanceof Error ? e.message : "削除できませんでした");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="mb-5 text-right">
        <button type="button" className="text-[13px] text-alert hover:underline" onClick={() => setOpen(true)}>
          この入居者を削除
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={remove} className="mb-5 space-y-3 rounded-3xl border-2 border-alert/40 bg-alert-soft p-5">
      <p className="text-[15px] font-bold text-alert">「{resident.name}」さんを削除します。元に戻せません。</p>
      <p className="text-[13px] leading-relaxed">
        資料ファイル・状態の確認・家族面談・家族アンケートの回答・判定の記録がすべて消えます。発行済みのアンケートのURLも使えなくなります。
      </p>
      <Field label={`確認のため、お名前「${resident.name}」を入力してください`}>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      {error && <Notice tone="alert">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" busy={busy} disabled={!matches} className="border-2 border-alert">
          削除する
        </Button>
        <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
          やめる
        </Button>
      </div>
    </form>
  );
}

const STEP_ORDER: StepKey[] = ["documents", "profile", "interview", "survey", "judge"];

/** 4つの手順の進み具合と、次にやること */
function ProgressBar({ progress }: { progress: Progress }) {
  const { done, next } = progress;
  const go = (k: StepKey) => document.getElementById(`step-${k}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div className="mb-6 rounded-3xl bg-sheet p-4 shadow-card sm:p-5">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STEP_ORDER.map((k, i) => (
          <li key={k}>
            <button
              type="button"
              onClick={() => go(k)}
              className={cx(
                "flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-[14px] hover:bg-paper",
                next?.step === k && !next.waiting ? "font-bold text-ink" : done[k] ? "text-ink-soft" : "text-mute",
              )}
            >
              <StepBadge n={i + 1} done={done[k]} current={next?.step === k && !next.waiting} />
              {STEP_LABELS[k]}
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
        {next ? (
          <>
            <p className="text-[15px]">
              <span className="mr-2 text-[13px] text-ink-soft">{next.waiting ? "いまの状態" : "次にやること"}</span>
              <span className="font-bold">{next.text}</span>
            </p>
            {!next.waiting && (
              <Button variant="quiet" className="min-h-9 px-3 text-[13px]" onClick={() => go(next.step)}>
                {STEP_LABELS[next.step]}へ移動
              </Button>
            )}
          </>
        ) : (
          <p className="text-[15px] font-bold text-grade-a">判定まで完了しています</p>
        )}
      </div>
    </div>
  );
}

const stepProps = (k: StepKey, progress: Progress) => ({
  id: `step-${k}`,
  done: progress.done[k],
  current: progress.next?.step === k && !progress.next.waiting,
});

// ---------- 1. 資料と追記 ----------

function DocumentsStep({
  resident,
  facilityId,
  progress,
  onChange,
}: {
  resident: Resident;
  facilityId: string;
  progress: Progress;
  onChange: () => void;
}) {
  const { api } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const elapsed = useElapsed(busy === "extract");
  const [notes, setNotes] = useState({
    staffNotes: resident.staffNotes,
    interviewNotes: resident.interviewNotes,
    priorFacilityNotes: resident.priorFacilityNotes,
  });
  const dirty =
    notes.staffNotes !== resident.staffNotes ||
    notes.interviewNotes !== resident.interviewNotes ||
    notes.priorFacilityNotes !== resident.priorFacilityNotes;

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setBusy("upload");
    try {
      for (const f of Array.from(files)) {
        if (!ALLOWED.includes(f.type)) throw new Error(`${f.name}：PDF・画像（JPEG/PNG/WebP）・テキストのみ登録できます`);
        if (f.size > 20 * 1024 * 1024) throw new Error(`${f.name}：20MB以下のファイルにしてください`);
        const safe = f.name.replace(/[^\w.\-぀-ヿ一-龯]/g, "_").slice(-80);
        const path = `facilities/${facilityId}/residents/${resident.id}/${Date.now()}-${safe}`;
        try {
          await uploadBytes(ref(clientStorage(), path), f, { contentType: f.type });
        } catch (e) {
          throw new Error(storageErrorMessage(e, f.name));
        }
        await api(`/api/residents/${resident.id}/documents`, { method: "POST", body: JSON.stringify({ path, name: f.name }) });
      }
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "アップロードできませんでした");
    } finally {
      setBusy(null);
    }
  }

  async function remove(path: string) {
    setBusy(path);
    try {
      await api(`/api/residents/${resident.id}/documents?path=${encodeURIComponent(path)}`, { method: "DELETE" });
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "削除できませんでした");
    } finally {
      setBusy(null);
    }
  }

  async function saveNotes() {
    setBusy("notes");
    setError(null);
    try {
      await api(`/api/residents/${resident.id}`, { method: "PATCH", body: JSON.stringify(notes) });
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(null);
    }
  }

  async function extract() {
    setBusy("extract");
    setError(null);
    try {
      if (dirty) await api(`/api/residents/${resident.id}`, { method: "PATCH", body: JSON.stringify(notes) });
      await api(`/api/residents/${resident.id}/extract`, { method: "POST" });
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "読み取りに失敗しました");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Step
      n={1}
      title="資料と追記"
      status={resident.documents.length ? `資料 ${resident.documents.length}件` : undefined}
      {...stepProps("documents", progress)}
    >
      <p className="mb-4 text-[14px] text-ink-soft">
        主治医意見書・ケアプラン・看護サマリー・面談時の議事録などをアップロードし、資料にない情報を追記します。
      </p>

      <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand bg-brand-tint px-4 py-7 text-center transition-colors hover:bg-brand-soft">
        <span className="text-[15px] font-semibold text-brand-strong">{busy === "upload" ? "アップロード中…" : "ファイルを選ぶ"}</span>
        <span className="mt-1 text-[13px] text-ink-soft">主治医意見書・ケアプラン・看護サマリー・面談時の議事録など</span>
        <span className="text-[12px] text-mute">複数のファイルをまとめて選べます。PDF・写真（JPEG/PNG/WebP）・テキスト、1件20MBまで</span>
        <input
          type="file"
          multiple
          accept=".pdf,image/jpeg,image/png,image/webp,.txt"
          className="sr-only"
          disabled={busy !== null}
          onChange={(e) => {
            upload(e.target.files);
            e.target.value = "";
          }}
        />
      </label>

      {resident.documents.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-2xl border-2 border-line bg-paper">
          {resident.documents.map((d) => (
            <li key={d.path} className="flex items-center gap-3 px-3 py-2 text-[14px]">
              <span className="min-w-0 flex-1 truncate">{d.name}</span>
              <span className="text-[12px] text-mute">{kb(d.size)}</span>
              <Button variant="danger" className="min-h-8 px-2 text-[13px]" busy={busy === d.path} onClick={() => remove(d.path)}>
                削除
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 space-y-4">
        <Field label="病状・個人情報の追記" hint="資料と食い違う場合は、こちらの内容を優先して読み取ります。">
          <Textarea rows={4} value={notes.staffNotes} onChange={(e) => setNotes({ ...notes, staffNotes: e.target.value })} />
        </Field>
        <Field label="面談メモ">
          <Textarea rows={3} value={notes.interviewNotes} onChange={(e) => setNotes({ ...notes, interviewNotes: e.target.value })} />
        </Field>
        <Field label="前施設・ケアマネからの申し送り（トラブル情報など）">
          <Textarea rows={3} value={notes.priorFacilityNotes} onChange={(e) => setNotes({ ...notes, priorFacilityNotes: e.target.value })} />
        </Field>
      </div>

      {error && <div className="mt-4"><Notice tone="alert">{error}</Notice></div>}

      <div className="mt-4 flex flex-wrap gap-3">
        <Button onClick={extract} busy={busy === "extract"} disabled={busy !== null && busy !== "extract"}>
          {resident.profile ? "AIでもう一度読み取る" : "AIで状態を読み取る"}
        </Button>
        {dirty && (
          <Button variant="quiet" onClick={saveNotes} busy={busy === "notes"}>
            追記を保存
          </Button>
        )}
      </div>
      {busy === "extract" && (
        <p className="mt-2 text-[13px] text-ink-soft" aria-live="polite">
          資料を読み取っています（{elapsed}秒）。資料の量によって1〜2分かかります。この画面のままお待ちください。
        </p>
      )}
    </Step>
  );
}

// ---------- 2. 状態の確認 ----------

function ProfileStep({ resident, progress, onChange }: { resident: Resident; progress: Progress; onChange: () => void }) {
  const { api } = useAuth();
  const [draft, setDraft] = useState<ResidentProfile>(resident.profile ?? emptyProfile());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/residents/${resident.id}`, { method: "PATCH", body: JSON.stringify({ profile: draft }) });
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  }

  const status = !resident.profile
    ? "未登録"
    : resident.profileConfirmed
      ? "確認済み"
      : "AIの読み取り結果・未確認";

  return (
    <Step n={2} title="状態の確認" status={status} {...stepProps("profile", progress)}>
      {resident.profile && !resident.profileConfirmed && (
        <div className="mb-4">
          <Notice>
            AI が読み取った内容です。各項目の下の「根拠」を見て、違うところを直してから保存してください。根拠がない項目は、資料に記載が見つからなかったものです。判定は保存後に行えます。
          </Notice>
        </div>
      )}
      {resident.extraction && resident.extraction.uncertain.length > 0 && (
        <div className="mb-5 rounded-2xl bg-paper p-4">
          <h3 className="mb-1 text-[14px] font-bold">面談で確認したい点</h3>
          <ul className="list-disc space-y-0.5 pl-5 text-[14px]">
            {resident.extraction.uncertain.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-mute">
            {fmt(resident.extraction.at)} 読み取り（{resident.extraction.model}）
          </p>
        </div>
      )}
      {!resident.profile && (
        <p className="mb-4 text-[14px] text-ink-soft">
          1 で AI に読み取らせるか、下の項目を直接入力して保存してください。
        </p>
      )}
      <ProfileForm value={draft} onChange={setDraft} ai={resident.extraction?.profile} evidence={resident.extraction?.evidence} />
      {error && <div className="mt-4"><Notice tone="alert">{error}</Notice></div>}
      <Button className="mt-5" onClick={save} busy={busy}>
        {resident.profileConfirmed ? "変更を保存" : "確認して保存"}
      </Button>
    </Step>
  );
}

// ---------- 3. 家族面談 ----------

type InterviewDraft = ReturnType<typeof emptyInterview>;

function InterviewStep({ resident, progress, onChange }: { resident: Resident; progress: Progress; onChange: () => void }) {
  const { api } = useAuth();
  const [draft, setDraft] = useState<InterviewDraft>(() => {
    if (!resident.interview) return emptyInterview();
    const { recordedAt: _a, recordedBy: _b, ...rest } = resident.interview;
    void _a;
    void _b;
    return rest;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // B-2 は、はじめての記録で自分で触るまでは、状態の確認（2）の症状に合わせて表示する
  // （AI の読み取りや保存で 2 が変わったときにも追いつくように、値として持たずに毎回求める）
  const [bpsdTouched, setBpsdTouched] = useState(false);
  const autoBpsd = !resident.interview && !bpsdTouched;
  const bpsd: InterviewDraft["bpsd"] = autoBpsd
    ? resident.profile
      ? BEHAVIORS.filter((b) => resident.profile!.cognition[b.id]).map((b) => b.id)
      : []
    : draft.bpsd;
  const set = (patch: Partial<InterviewDraft>) => {
    if (patch.bpsd) setBpsdTouched(true);
    setDraft({ ...draft, ...patch });
  };
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const checklist = interviewChecklist(resident.profile, resident.extraction?.uncertain ?? []);
  const iv = resident.interview;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/residents/${resident.id}`, { method: "PATCH", body: JSON.stringify({ interview: { ...draft, bpsd } }) });
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Step n={3} title="家族面談" status={iv ? `${fmt(iv.recordedAt)} 記録（${iv.recordedBy}）` : "未記録"} {...stepProps("interview", progress)}>
      <p className="mb-4 text-[14px] text-ink-soft">
        ご家族の来設・見学・相談のときに、スタッフが入力します。ご家族には表示されない、施設内の記録です。
      </p>

      <details className="mb-5 rounded-2xl bg-brand-tint" open={!iv}>
        <summary className="cursor-pointer px-4 py-3 text-[14px] font-bold">面談でご家族に確認すること（{checklist.length}件）</summary>
        <ul className="list-disc space-y-1 px-4 pb-4 pl-9 text-[14px]">
          {checklist.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </details>

      <h3 className="mb-1 text-[16px] font-bold">A. ご家族の言動・態度</h3>
      <p className="mb-3 text-[12px] text-mute">見たこと・聞いたことを、そのまま記録してください。</p>
      <div className="space-y-5">
        <Question label="A-1. 面談時の態度・言葉遣い" note="当てはまるものをすべて">
          <div className="grid gap-x-6 sm:grid-cols-2">
            {ATTITUDES.map((o) => (
              <Check key={o.value} label={o.label} checked={draft.attitudes.includes(o.value)} onChange={() => set({ attitudes: toggle(draft.attitudes, o.value) })} />
            ))}
          </div>
          <Note label="A-1 その他" placeholder="その他（録音された、細かい詮索があった など）" value={draft.attitudeNote} onChange={(v) => set({ attitudeNote: v })} />
        </Question>
        <Question label="A-2. 前の施設・サービスから移る理由" note="当てはまるものをすべて">
          <MultiChoice options={LEAVE_REASONS} value={draft.leaveReasons} onChange={(v) => set({ leaveReasons: v })} />
          <Note label="A-2 その他" placeholder="その他・補足" value={draft.leaveNote} onChange={(v) => set({ leaveNote: v })} />
        </Question>
        <Question label="A-3. 施設への期待・要求の水準" note="当てはまるものをすべて">
          <MultiChoice options={DEMAND_LEVELS} value={draft.demands} onChange={(v) => set({ demands: v })} />
          <Note label="A-3 その他" placeholder="その他・補足（ご家族の言葉など）" value={draft.demandNote} onChange={(v) => set({ demandNote: v })} />
        </Question>
        <Question label="A-4. 親族間の関係" note="当てはまるものをすべて">
          <MultiChoice options={FAMILY_RELATIONS} value={draft.familyRelations} onChange={(v) => set({ familyRelations: v })} />
          <Note label="A-4 その他" placeholder="その他・補足" value={draft.familyNote} onChange={(v) => set({ familyNote: v })} />
        </Question>
        <Question label="A-5. 相談員の所感" note="1＝安全そう、5＝かなり要注意">
          <Choice
            options={([1, 2, 3, 4, 5] as const).map((n) => ({ value: n, label: String(n) }))}
            value={draft.staffConcern}
            onChange={(v) => set({ staffConcern: v })}
            inline
          />
          <Note
            label="所感メモ"
            placeholder="所感メモ（気になった言葉や違和感を、そのまま書いてください）"
            value={draft.staffConcernNote}
            onChange={(v) => set({ staffConcernNote: v })}
            rows={3}
          />
        </Question>
      </div>

      <h3 className="mt-7 mb-3 text-[16px] font-bold">B. ご本人の状態</h3>
      <div className="space-y-5">
        <Question label="B-2. BPSD（周辺症状）" note="当てはまるものをすべて。2 の「状態の確認」でチェックした症状は最初から入っています">
          <div className="grid gap-x-6 sm:grid-cols-2">
            {BPSD_ITEMS.map((o) => (
              <Check key={o.value} label={o.label} checked={bpsd.includes(o.value)} onChange={() => set({ bpsd: toggle(bpsd, o.value) })} />
            ))}
          </div>
          <Note label="B-2 その他の症状" placeholder="その他（帰宅願望、収集癖、飲酒・喫煙への執着など）" value={draft.bpsdNote} onChange={(v) => set({ bpsdNote: v })} />
        </Question>
        <Question label="B-3. ご本人の入居への納得度">
          <Choice options={CONSENTS} value={draft.consent} onChange={(v) => set({ consent: v })} />
          <Input
            className="mt-2"
            aria-label="B-3 補足"
            placeholder="補足（ご本人の言葉など）"
            value={draft.consentNote}
            onChange={(e) => set({ consentNote: e.target.value })}
          />
        </Question>
      </div>
      <p className="mt-3 text-[12px] text-mute">要介護度・日常生活自立度・急変・事故のリスクは、2 の「状態の確認」で入力します。</p>

      {error && <div className="mt-4"><Notice tone="alert">{error}</Notice></div>}
      <Button className="mt-5" onClick={save} busy={busy}>
        {iv ? "面談の記録を更新" : "面談の記録を保存"}
      </Button>
    </Step>
  );
}

/** 複数選択（選択肢の下に、具体的な言動のイメージを小さく出す） */
function MultiChoice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string; example: string }[];
  value: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <div className="space-y-1">
      {options.map((o) => (
        <Check
          key={o.value}
          label={o.label}
          checked={value.includes(o.value)}
          onChange={(on) => onChange(on ? [...value, o.value] : value.filter((x) => x !== o.value))}
          note={o.example ? <span className="block text-[12px] text-mute">{o.example}</span> : undefined}
        />
      ))}
    </div>
  );
}

/** 設問の下の自由記述欄 */
function Note({
  label,
  placeholder,
  value,
  onChange,
  rows = 2,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return <Textarea rows={rows} className="mt-2" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />;
}

function Question({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[14px] font-bold">
        {label}
        {note && <span className="ml-2 text-[12px] font-normal text-mute">{note}</span>}
      </legend>
      {children}
    </fieldset>
  );
}

/** 単一選択（未選択も可）。もう一度押すと選択を外せる */
function Choice<T extends string | number>({
  options,
  value,
  onChange,
  inline,
}: {
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (v: T | null) => void;
  inline?: boolean;
}) {
  return (
    <div role="radiogroup" className={cx("flex flex-wrap gap-2", !inline && "sm:flex-col sm:items-start")}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on ? null : o.value)}
            className={cx(
              "min-h-10 rounded-full border-2 px-4 text-left text-[14px] transition-colors",
              inline && "min-w-12 text-center",
              on ? "border-brand bg-brand-tint font-bold text-brand-strong" : "border-line bg-sheet hover:border-brand-soft",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- 4. 家族アンケート ----------

function SurveyStep({
  resident,
  questions,
  progress,
  onChange,
}: {
  resident: Resident;
  questions: SurveyQuestion[];
  progress: Progress;
  onChange: () => void;
}) {
  const { api } = useAuth();
  const logo = useFacilityLogo();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const s = resident.survey;
  const hasDynamic = questions.some((q) => q.dynamic);
  const waiting = Boolean(s && !s.submittedAt);
  const issuedAt = s?.issuedAt;

  // 発行済みで回答待ちなら、URL・QR コード・案内をいつでも出せるように取り直す
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    api<{ url: string | null; reason: string | null }>(`/api/residents/${resident.id}/survey-link`)
      .then((r) => {
        if (!alive) return;
        setUrl(r.url);
        setReason(r.url ? null : r.reason);
      })
      .catch(() => alive && setReason("URLを読み込めませんでした。画面を読み込み直してください"));
    return () => {
      alive = false;
    };
  }, [api, resident.id, waiting, issuedAt]);

  async function issue() {
    if (s && !confirm("URLを発行し直すと、前のURLは使えなくなります。発行しますか？")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ url: string }>(`/api/residents/${resident.id}/survey-link`, { method: "POST" });
      setUrl(res.url);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "発行できませんでした");
    } finally {
      setBusy(false);
    }
  }

  const status = !s ? "未発行" : s.submittedAt ? `${fmt(s.submittedAt)} 回答` : `回答待ち（${fmt(s.expiresAt)}まで有効）`;

  return (
    <Step n={4} title="家族アンケート" status={status} {...stepProps("survey", progress)}>
      <p className="mb-4 text-[14px] text-ink-soft">
        URLを発行して、ご家族にメールやLINEで送るか、面談の場で QR コードを読み取ってもらってください。ログインなしで、スマホから回答できます。
        {!s && !resident.profileConfirmed && " 先に 2 の状態を保存しておくと、医療的ケアに応じた設問が自動で追加されます。"}
      </p>
      {hasDynamic && !s?.submittedAt && (
        <p className="mb-4 text-[13px] text-ink-soft">医療的ケアがあるため「急変時の対応」の設問を追加しています。</p>
      )}

      {url && (
        <div className="mb-4 rounded-2xl border-2 border-brand-soft bg-brand-tint p-3">
          <p className="mb-2 text-[13px] font-semibold">ご家族に送るURL・QR コード</p>
          <div className="flex flex-wrap gap-2">
            <input readOnly value={url} className="min-w-0 flex-1 rounded-xl border-2 border-line bg-sheet px-3 py-1.5 text-[13px]" onFocus={(e) => e.target.select()} />
            <Button
              variant="quiet"
              className="min-h-9 text-[13px]"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                setCopied(true);
              }}
            >
              {copied ? "コピーしました" : "コピー"}
            </Button>
          </div>
          <div className="mt-3 border-t border-brand-soft pt-3">
            <SurveyQr url={url} logo={logo} />
            <div className="mt-3">
              <SurveySheetButton url={url} residentName={resident.name} expiresAt={s?.expiresAt ?? null} />
            </div>
          </div>
        </div>
      )}

      {!url && waiting && reason && <p className="mb-4 text-[13px] text-ink-soft">{reason}</p>}
      {error && <div className="mb-4"><Notice tone="alert">{error}</Notice></div>}

      <div className="flex flex-wrap gap-3">
        <Button variant={s ? "quiet" : "primary"} onClick={issue} busy={busy}>
          {s ? "URLを発行し直す" : "アンケートURLを発行"}
        </Button>
      </div>
      <p className="mt-2 text-[12px] text-mute">紙で回答してもらった場合は、このURLを開いてスタッフが代わりに入力できます。</p>

      {s?.submittedAt && s.answers && (
        <dl className="mt-6 divide-y divide-line rounded-2xl bg-paper">
          {questions.map((q) => {
            const a = s.answers![q.id];
            const shown =
              q.type === "text"
                ? (a as string) || "（記入なし）"
                : (Array.isArray(a) ? a : a ? [a] : []).map((v) => labelOf(questions, q.id, v)).join("、") || "（未回答）";
            const follow = q.followUp
              ? (s.answers![q.followUp.id] as string | undefined)
              : q.other
                ? (s.answers![`${q.id}_other`] as string | undefined)
                : undefined;
            return (
              <div key={q.id} className="px-4 py-3">
                <dt className="text-[13px] text-ink-soft">{q.text}</dt>
                <dd className="mt-0.5 text-[14px] font-semibold whitespace-pre-wrap">
                  {shown}
                  {follow && <span className="mt-1 block font-normal">{q.other ? `その他：${follow}` : follow}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </Step>
  );
}

// ---------- 5. 判定 ----------

function JudgeStep({
  resident,
  judgments,
  progress,
  onChange,
}: {
  resident: Resident;
  judgments: JudgmentRecord[];
  progress: Progress;
  onChange: () => void;
}) {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const latest = judgments[0];
  const canJudge = Boolean(resident.profile && resident.profileConfirmed);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ judgment: JudgmentRecord }>(`/api/residents/${resident.id}/judge`, { method: "POST" });
      setFreshId(res.judgment.id);
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "判定できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside id="step-judge" className="scroll-mt-6 lg:self-start">
      <div
        className={cx(
          "rounded-3xl border-2 bg-sheet p-5 shadow-card",
          progress.next?.step === "judge" ? "border-brand" : "border-transparent",
        )}
      >
        <div className="mb-4 flex items-center gap-3">
          <StepBadge n={5} done={progress.done.judge} current={progress.next?.step === "judge"} />
          <h2 className="text-[18px] font-bold">入居判定</h2>
        </div>
        {progress.stale && (
          <div className="mb-4">
            <Notice>前回の判定のあとで、資料・状態・アンケートが変わりました。もう一度判定してください。</Notice>
          </div>
        )}
        {!canJudge && (
          <p className="mb-4 text-[14px] text-ink-soft">2 で状態を確認・保存すると判定できます。家族アンケートの回答がなくても判定できます。</p>
        )}
        {canJudge && !resident.survey?.submittedAt && (
          <p className="mb-4 text-[13px] text-ink-soft">家族アンケートの回答がまだないため、「事前に説明すべき点」は出ません。</p>
        )}
        {error && <div className="mb-4"><Notice tone="alert">{error}</Notice></div>}
        <Button onClick={run} busy={busy} disabled={!canJudge} className="w-full">
          {latest ? "最新の情報でもう一度判定" : "判定する"}
        </Button>

        {latest && (
          <div className="mt-6 border-t border-line pt-6">
            <JudgmentSummary record={latest} fresh={latest.id === freshId} />
          </div>
        )}
        {latest && resident.textAnalysis && resident.textAnalysis.findings.length > 0 && (
          <TextFindings resident={resident} busy={busy} onRejudge={run} />
        )}
      </div>
    </aside>
  );
}

/** 自由記述から AI が見つけた所見。スタッフが「該当しない」で外すと、判定し直してスコアから除く */
function TextFindings({ resident, busy, onRejudge }: { resident: Resident; busy: boolean; onRejudge: () => Promise<void> }) {
  const { api } = useAuth();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const a = resident.textAnalysis!;
  // 同じ種類の所見は1枚にまとめる（点数も種類ごとに1回）
  const groups = groupFindings(a.findings);

  async function toggle(kind: string, keys: string[], dismissed: boolean) {
    setSaving(kind);
    setError(null);
    try {
      await api(`/api/residents/${resident.id}/text-findings`, { method: "POST", body: JSON.stringify({ keys, dismissed }) });
      await onRejudge();
    } catch (e) {
      setError(e instanceof Error ? e.message : "変更できませんでした");
    } finally {
      setSaving(null);
    }
  }

  return (
    <details className="mt-5 rounded-2xl bg-paper" open>
      <summary className="cursor-pointer px-4 py-3 text-[14px] font-bold">自由記述から AI が見つけた点（{groups.length}件）</summary>
      <div className="space-y-2 px-3 pb-3">
        <p className="px-1 text-[12px] text-ink-soft">
          カスハラ予測スコアに、種類ごとに 弱 5点・中 10点・強 15点（合計 30 点まで）で入ります。読み違いなら「該当しない」を押してください。判定し直してスコアから外します。
        </p>
        {groups.map((g) => {
          const keys = g.findings.map(findingKey);
          const off = keys.every((k) => a.dismissed.includes(k));
          return (
            <div key={g.kind} className={cx("rounded-2xl border-2 bg-sheet p-3 text-[13px]", off ? "border-line opacity-60" : "border-brand-soft")}>
              <p className="flex flex-wrap items-center gap-x-2 font-bold">
                {findingLabel(g.kind)}
                <span className="text-[12px] font-normal text-mute">強さ：{STRENGTH_LABELS[g.strength]}</span>
                {g.findings.length > 1 && <span className="text-[12px] font-normal text-mute">・{g.findings.length}か所</span>}
                {off && <span className="rounded-full bg-line px-2 text-[11px] font-normal">該当しない</span>}
              </p>
              <ul className="mt-1 space-y-1.5">
                {g.findings.map((f) => (
                  <li key={findingKey(f)}>
                    <p className={cx("leading-relaxed", off && "line-through")}>「{f.quote}」</p>
                    <p className="text-[11px] text-mute">{f.source}</p>
                  </li>
                ))}
              </ul>
              <Button
                variant="quiet"
                className="mt-1.5 min-h-8 px-3 text-[12px]"
                busy={saving === g.kind}
                disabled={busy || (saving !== null && saving !== g.kind)}
                onClick={() => toggle(g.kind, keys, !off)}
              >
                {off ? "スコアに戻す" : "該当しない"}
              </Button>
            </div>
          );
        })}
        {error && <Notice tone="alert">{error}</Notice>}
        <p className="px-1 text-[11px] text-mute">{fmt(a.at)} 解析（{a.model}）</p>
      </div>
    </details>
  );
}

/** 処理中の経過秒数（長い処理で止まっていないことを見せる） */
function useElapsed(running: boolean) {
  const [sec, setSec] = useState(0);
  const start = useRef(0);
  useEffect(() => {
    if (!running) return;
    start.current = Date.now();
    const t = setInterval(() => setSec(Math.floor((Date.now() - start.current) / 1000)), 1000);
    return () => {
      clearInterval(t);
      setSec(0);
    };
  }, [running]);
  return sec;
}
