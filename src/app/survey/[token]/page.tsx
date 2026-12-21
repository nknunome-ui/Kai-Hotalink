"use client";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import type { SurveyAnswers, SurveyQuestion } from "@/lib/domain/survey";

interface SurveyData {
  facilityName: string;
  facilityLogo: string | null;
  residentName: string;
  submitted: boolean;
  expiresAt: string;
  questions: SurveyQuestion[];
}

export default function SurveyPage() {
  return (
    <Suspense fallback={<Frame><p className="text-[17px] text-mute">読み込み中…</p></Frame>}>
      <Survey />
    </Suspense>
  );
}

function Survey() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<SurveyData | null>(null);
  const [answers, setAnswers] = useState<SurveyAnswers>({});
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch(`/api/survey/${token}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "読み込めませんでした");
        setData(body);
      })
      .catch((e) => setLoadError(e.message));
  }, [token]);

  // ご家族には施設からのアンケートとして見えるよう、タブの名前とアイコンも施設のものにする
  useEffect(() => {
    if (!data) return;
    document.title = data.facilityName ? `${data.facilityName}　ご入居前のアンケート` : "ご入居前のアンケート";
    document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]').forEach((l) => l.remove());
    const link = document.createElement("link");
    link.rel = "icon";
    link.href = data.facilityLogo ?? "data:,";
    document.head.appendChild(link);
  }, [data]);

  if (loadError) return <Frame><p className="text-[17px]">{loadError}</p></Frame>;
  if (!data) return <Frame><p className="text-[17px] text-mute">読み込み中…</p></Frame>;
  if (data.submitted || done) {
    return (
      <Frame facility={data.facilityName} logo={data.facilityLogo}>
        <h1 className="mb-3 text-[24px] font-bold">ご回答ありがとうございました</h1>
        <p className="text-[17px] leading-relaxed">
          いただいた内容は、{data.facilityName}の担当者が拝見し、ご入居前のご説明やご相談に使わせていただきます。内容を変更したい場合は、施設にお問い合わせください。
        </p>
      </Frame>
    );
  }

  const required = data.questions.filter((q) => q.required);
  const answered = required.filter((q) => {
    const a = answers[q.id];
    return Array.isArray(a) ? a.length > 0 : Boolean(a);
  }).length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const missing = required.find((q) => {
      const a = answers[q.id];
      return Array.isArray(a) ? a.length === 0 : !a;
    });
    // 「その他」を選んだのに内容が空
    const otherEmpty = data!.questions.find((q) => {
      if (!q.other) return false;
      const a = answers[q.id];
      const chose = Array.isArray(a) ? a.includes("other") : a === "other";
      return chose && !String(answers[`${q.id}_other`] ?? "").trim();
    });
    if (missing || otherEmpty) {
      setError(missing ? "まだ答えていない質問があります" : "「その他」を選んだ質問に、内容をご記入ください");
      document.getElementById(`q-${(missing ?? otherEmpty)!.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/survey/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? "送信できませんでした");
      setDone(true);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "送信できませんでした");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Frame facility={data.facilityName} logo={data.facilityLogo}>
      <h1 className="mb-3 text-[24px] font-bold leading-snug">{data.residentName} 様のご入居にあたってのアンケート</h1>
      <p className="mb-2 text-[16px] leading-relaxed text-ink-soft">
        ご本人の普段のご様子と、ご家族のお考え・ご希望をうかがい、事前のご説明や受け入れ準備に役立てるためのアンケートです。良い・悪いの正解はありませんので、率直なお気持ちをお聞かせください。
      </p>
      <p className="mb-8 text-[14px] text-mute">所要時間は約30分です。途中で閉じると入力した内容は消えるので、時間のあるときにお答えください。ご本人の状態は、おおよそで大丈夫です。</p>

      <form onSubmit={submit} className="space-y-6">
        {data.questions.map((q, i) => (
          <div key={q.id} className="space-y-3">
            {q.section && (
              <h2 className="flex items-center gap-2 pt-4 text-[19px] font-bold text-brand-strong">
                <span className="h-5 w-1.5 rounded-full bg-brand" aria-hidden />
                {q.section}
              </h2>
            )}
            <QuestionCard
              n={i + 1}
              q={q}
              value={answers[q.id]}
              follow={q.followUp ? (answers[q.followUp.id] as string | undefined) : undefined}
              other={answers[`${q.id}_other`] as string | undefined}
              onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))}
              onFollow={(v) => q.followUp && setAnswers((a) => ({ ...a, [q.followUp!.id]: v }))}
              onOther={(v) => setAnswers((a) => ({ ...a, [`${q.id}_other`]: v }))}
            />
          </div>
        ))}

        <div className="sticky bottom-0 -mx-4 border-t border-line bg-paper/95 px-4 py-4 backdrop-blur">
          {error && <p role="alert" className="mb-3 text-[15px] font-semibold text-alert">{error}</p>}
          <div className="flex items-center gap-4">
            <span className="text-[14px] text-ink-soft">
              {answered} / {required.length} 問に回答
            </span>
            <button
              type="submit"
              disabled={busy}
              className="ml-auto min-h-12 rounded-full bg-brand-strong px-7 text-[17px] font-bold text-white shadow-[0_2px_0_var(--color-brand-deep)] disabled:opacity-60"
            >
              {busy ? "送信中…" : "回答を送信"}
            </button>
          </div>
        </div>
      </form>
    </Frame>
  );
}

function Frame({ facility, logo, children }: { facility?: string; logo?: string | null; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b-4 border-brand-soft bg-sheet px-4 py-3">
        <p className="mx-auto flex max-w-xl items-center gap-2 text-[16px] font-bold text-brand-strong">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- 施設が登録したロゴ（data URL）
            <img src={logo} alt="" className="h-9 w-auto max-w-24 object-contain" />
          ) : (
            <svg viewBox="0 0 32 32" className="size-6" aria-hidden>
              <circle cx="16" cy="16" r="15" fill="var(--color-brand-soft)" />
              <circle cx="16" cy="16" r="9" fill="var(--color-brand)" />
            </svg>
          )}
          {facility ?? ""}
        </p>
      </header>
      <main className="mx-auto max-w-xl px-4 py-8">{children}</main>
    </div>
  );
}

function QuestionCard({
  n,
  q,
  value,
  follow,
  other,
  onChange,
  onFollow,
  onOther,
}: {
  n: number;
  q: SurveyQuestion;
  value: string | string[] | undefined;
  follow?: string;
  other?: string;
  onChange: (v: string | string[]) => void;
  onFollow: (v: string) => void;
  onOther: (v: string) => void;
}) {
  const list = Array.isArray(value) ? value : [];
  const choseOther = q.other && (q.type === "single" ? value === "other" : list.includes("other"));
  return (
    <fieldset id={`q-${q.id}`} className="scroll-mt-6 rounded-3xl bg-sheet p-5 shadow-card sm:p-6">
      <legend className="sr-only">質問 {n}</legend>
      <p className="mb-4 flex gap-3 text-[17px] font-bold leading-relaxed">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-strong text-[15px] text-white">{n}</span>
        <span>
          {q.text}
          {q.recommended && <span className="ml-2 align-middle text-[13px] font-semibold text-brand-strong">（できるだけご記入ください）</span>}
          {q.type === "multi" && <span className="ml-2 align-middle text-[13px] font-normal text-mute">（いくつでも）</span>}
        </span>
      </p>
      {q.type === "text" && !q.short && q.hint && (
        <p id={`hint-${q.id}`} className="mb-2 rounded-2xl bg-brand-tint px-3 py-2 text-[14px] leading-relaxed text-ink-soft">
          {q.hint}
        </p>
      )}
      {q.type === "text" && q.short ? (
        <input
          type="text"
          maxLength={200}
          placeholder={q.hint}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-12 w-full rounded-2xl border-2 border-line px-3 py-2 text-[16px] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-tint"
        />
      ) : q.type === "text" ? (
        <textarea
          rows={5}
          maxLength={2000}
          aria-describedby={q.hint ? `hint-${q.id}` : undefined}
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-2xl border-2 border-line px-3 py-2 text-[16px] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-tint"
        />
      ) : (
        <div className="space-y-2">
          {q.options!.map((o) => {
            const checked = q.type === "single" ? value === o.value : list.includes(o.value);
            const limitReached = q.type === "multi" && !!q.maxSelect && list.length >= q.maxSelect && !checked;
            return (
              <label
                key={o.value}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-2.5 text-[16px] leading-snug transition-colors ${
                  checked ? "border-brand bg-brand-tint font-bold" : "border-line hover:border-brand-soft"
                } ${limitReached ? "opacity-50" : ""}`}
              >
                <input
                  type={q.type === "single" ? "radio" : "checkbox"}
                  name={q.id}
                  checked={checked}
                  disabled={limitReached}
                  onChange={() => {
                    if (q.type === "single") onChange(o.value);
                    else onChange(checked ? list.filter((v) => v !== o.value) : [...list, o.value]);
                  }}
                  className="size-5 shrink-0 accent-brand-strong"
                />
                {o.label}
              </label>
            );
          })}
        </div>
      )}
      {choseOther && (
        <label className="mt-3 block">
          <span className="mb-1 block text-[15px]">「その他」の内容をご記入ください</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={other ?? ""}
            onChange={(e) => onOther(e.target.value)}
            className="w-full rounded-2xl border-2 border-line px-3 py-2 text-[16px] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-tint"
          />
        </label>
      )}
      {q.followUp && value === q.followUp.whenValue && (
        <label className="mt-4 block">
          <span className="mb-1 block text-[15px]">{q.followUp.text}</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={follow ?? ""}
            onChange={(e) => onFollow(e.target.value)}
            className="w-full rounded-2xl border-2 border-line px-3 py-2 text-[16px] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-tint"
          />
        </label>
      )}
    </fieldset>
  );
}
