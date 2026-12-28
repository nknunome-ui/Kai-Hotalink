"use client";
import { useEffect, useRef, useState } from "react";
import type { JudgmentRecord } from "@/lib/domain/records";
import { buildReport, IMPACT_LABEL, type ReportAction } from "@/lib/domain/report";
import { INSISTENCE_LABELS, insistenceText, type Insistence, type InsistenceLevel } from "@/lib/domain/insistence";
import { SIGNAL_LABELS, type RelationRisk, type RelationSignal } from "@/lib/domain/relation";
import { CATEGORY_LABELS, GRADE_MEANINGS, type Category, type GeneratedDocument, type Reason } from "@/lib/domain/types";
import { GradeLantern, gradeColor } from "./GradeLantern";
import { JudgmentPrintButton } from "./JudgmentPrint";
import { SIGNAL_STYLE } from "./signalColors";
import { Button, cx } from "./ui";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" });

/** 右の欄に出す判定の要約。詳しくは下のレポートで読む。 */
export function JudgmentSummary({ record, fresh }: { record: JudgmentRecord; fresh: boolean }) {
  const r = record.result;
  const report = buildReport(r);
  const required = report.actions.filter((a) => a.required && a.kind !== "next").length;
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-[12px] font-bold text-ink-soft">判定1　医療・介護面の受け入れ</p>
        <GradeLantern grade={r.grade} animate={fresh} />
        <p className="mt-3 text-[15px] leading-relaxed">{report.headline}</p>
      </div>
      {r.relation && <SignalBig risk={r.relation} />}
      {r.insistence && <InsistenceChip insistence={r.insistence} />}
      <ul className="flex flex-wrap gap-2 text-[13px]">
        <li className="rounded-full bg-paper px-3 py-1">
          問題点 <b>{report.problems.length}</b>件
        </li>
        <li className="rounded-full bg-paper px-3 py-1">
          受け入れ前に必要 <b>{required}</b>件
        </li>
      </ul>
      <a
        href="#judgment-report"
        className="flex min-h-11 items-center justify-center rounded-full border-2 border-brand-soft px-4 font-bold text-brand-strong hover:border-brand hover:bg-brand-tint"
      >
        判定レポートを見る ↓
      </a>
      <p className="text-[12px] text-mute">
        {fmt(record.createdAt)}・{record.createdBy}・設定 v{record.settingsVersion}
      </p>
    </div>
  );
}

/** 判定レポート。結論 → 問題点 → やること → ご家族とのずれ → 書類 の順に読む。印刷にも使う。 */
export function JudgmentReport({ record, residentName }: { record: JudgmentRecord; residentName: string }) {
  const r = record.result;
  const report = buildReport(r);
  const color = gradeColor(r.grade);
  const ref = useRef<HTMLElement>(null);

  // 書類の文案は折りたたんでいるので、印刷するときだけ開いて中身も印刷する
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      opened = Array.from(ref.current?.querySelectorAll<HTMLDetailsElement>("details[data-print-open]:not([open])") ?? []);
      opened.forEach((d) => (d.open = true));
    };
    const after = () => opened.forEach((d) => (d.open = false));
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  return (
    <article
      ref={ref}
      id="judgment-report"
      className="mt-3 scroll-mt-6 overflow-hidden rounded-3xl bg-sheet shadow-card print:mt-0 print:rounded-none print:shadow-none"
    >
      {/* 表紙 */}
      <header className="border-b-4 px-5 py-5 sm:px-7" style={{ borderColor: color }}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-bold text-brand-strong">入居判定レポート</p>
            <h2 className="text-[22px] font-bold">{residentName} 様</h2>
            <p className="text-[12px] text-mute">
              {fmtDate(record.createdAt)} 作成・{record.createdBy}・受け入れ設定 v{record.settingsVersion}
            </p>
          </div>
          <JudgmentPrintButton record={record} residentName={residentName} />
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="flex items-center gap-4 rounded-2xl bg-paper p-4">
            <span
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full text-[30px] font-bold text-white"
              style={{ background: color }}
              aria-label={`判定 ${r.grade}`}
            >
              {r.grade}
            </span>
            <div>
              <p className="text-[12px] font-bold text-ink-soft">判定1　医療・介護面の受け入れ</p>
              <p className="text-[17px] font-bold">{GRADE_MEANINGS[r.grade].meaning}</p>
              <p className="text-[15px] leading-relaxed">{report.headline}</p>
            </div>
          </div>
          {r.relation && (
            <a href="#relation-risk" className="flex items-center gap-4 rounded-2xl bg-paper p-4 hover:bg-brand-tint">
              <span
                className="inline-flex size-14 shrink-0 items-center justify-center rounded-full border-[3px] text-[20px] font-bold"
                style={{ background: SIGNAL_STYLE[r.relation.signal].bg, color: SIGNAL_STYLE[r.relation.signal].fg, borderColor: SIGNAL_STYLE[r.relation.signal].bar }}
              >
                {r.relation.score}
              </span>
              <div>
                <p className="text-[12px] font-bold text-ink-soft">判定2　カスハラ発生予測</p>
                <p className="text-[17px] font-bold">{SIGNAL_LABELS[r.relation.signal]}</p>
                <p className="text-[13px] text-ink-soft">0〜100 点。内訳は下の「2」</p>
              </div>
            </a>
          )}
        </div>
      </header>

      <div className="space-y-8 px-5 py-6 sm:px-7">
        <Section n={1} title="問題点" note="判定を下げている理由です。上ほど重要です。">
          {report.problems.length === 0 ? (
            <p className="text-[14px] text-ink-soft">受け入れ範囲内で、負担の大きい項目はありません。</p>
          ) : (
            <ul className="space-y-2">
              {report.problems.map((p, i) => (
                <Problem key={i} reason={p} />
              ))}
            </ul>
          )}
        </Section>

        {r.relation && (
          <Section n={2} title="カスハラ発生予測（判定2）" note="面談の記録・アンケートの回答・ご家族の認識と資料の差から計算した目安です。ご家族には表示しないでください。">
            <RelationDetail risk={r.relation} />
            {r.insistence && <InsistenceDetail insistence={r.insistence} />}
          </Section>
        )}

        <Section
          n={r.relation ? 3 : 2}
          title="推奨アクション（判定3）"
          note="受け入れの判断と準備のために、施設で行うことの提案です。"
        >
          <ActionList actions={report.actions} />
        </Section>

        <Section n={r.relation ? 4 : 3} title="ご家族の考えとのずれ" note="ご家族が答えたご本人の状態と資料との差、ご家族の希望と施設の方針の違いです。判定の A〜E には含めていません。">
          {!r.surveyAnswered ? (
            <p className="text-[14px] text-ink-soft">家族アンケートの回答がまだありません。</p>
          ) : r.gaps.length === 0 ? (
            <p className="text-[14px] text-ink-soft">大きなずれはありません。</p>
          ) : (
            <ul className="space-y-2">
              {r.gaps.map((g, i) => (
                <li key={i} className="flex gap-3 rounded-2xl bg-paper p-3 text-[14px] leading-relaxed">
                  <span
                    className={cx(
                      "h-fit shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-bold",
                      g.level === "大" ? "bg-alert-soft text-alert" : g.level === "中" ? "bg-brand-tint text-brand-strong" : "bg-sheet text-ink-soft",
                    )}
                  >
                    ずれ {g.level}
                  </span>
                  <span>
                    {g.kind === "perception" && (
                      <span className="mr-2 text-[12px] font-bold text-ink-soft">状態の受け止め方</span>
                    )}
                    {g.explain}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {r.wishes.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-1 text-[13px] font-bold text-ink-soft">ご家族の希望（記録）</h4>
              <ul className="list-disc space-y-0.5 pl-5 text-[14px]">
                {r.wishes.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {record.pastExperienceSummary && (
            <div className="mt-4">
              <h4 className="mb-1 text-[13px] font-bold text-ink-soft">ご家族の自由記述（AI要約）</h4>
              <p className="text-[14px]">{record.pastExperienceSummary}</p>
            </div>
          )}
        </Section>

        {r.documents.length > 0 && (
          <Section n={r.relation ? 5 : 4} title="用意する書類（文案）" note="たたき台です。施設の書式に合わせて直してから使ってください。">
            <div className="space-y-2">
              {r.documents.map((d) => (
                <DocumentDraft key={d.kind} doc={d} />
              ))}
            </div>
          </Section>
        )}

        <details className="rounded-2xl bg-paper print:hidden">
          <summary className="cursor-pointer px-4 py-3 text-[14px] font-bold text-ink-soft">参考：点数の内訳</summary>
          <div className="px-4 pb-4">
            <Scores scores={r.categoryScores} total={r.riskScore} />
          </div>
        </details>

        <p className="border-t border-line pt-4 text-[12px] text-mute">
          この判定は判断材料です。入居の可否は施設の担当者が決めてください。
        </p>
      </div>
    </article>
  );
}

function Section({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid-page">
      <h3 className="flex items-center gap-2 text-[17px] font-bold">
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-brand-strong text-[14px] text-white">{n}</span>
        {title}
      </h3>
      {note && <p className="mt-1 mb-3 text-[13px] text-ink-soft">{note}</p>}
      {children}
    </section>
  );
}

function Problem({ reason }: { reason: Reason }) {
  const ko = reason.impact === "knockout";
  return (
    <li className={cx("flex gap-3 rounded-2xl p-3 text-[14px] leading-relaxed", ko ? "bg-alert-soft" : "bg-paper")}>
      <span
        className={cx(
          "h-fit shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-bold",
          ko ? "bg-alert text-white" : reason.impact === "review" ? "bg-grade-c text-white" : reason.impact === "condition" ? "bg-sheet text-ink-soft" : "bg-brand-tint text-brand-strong",
        )}
      >
        {IMPACT_LABEL[reason.impact]}
      </span>
      <span>
        <span className="mr-2 text-[12px] text-ink-soft">{CATEGORY_LABELS[reason.category]}</span>
        <span className={ko ? "font-bold text-alert" : undefined}>{reason.text}</span>
      </span>
    </li>
  );
}

const ACTION_LABEL: Record<ReportAction["kind"], string> = {
  resolve: "解消",
  prepare: "準備",
  explain: "説明",
  relation: "関係づくり",
  document: "書類",
  next: "次の対応",
};

function ActionList({ actions }: { actions: ReportAction[] }) {
  return (
    <ol className="space-y-2">
      {actions.map((a, i) => (
        <li
          key={i}
          className={cx(
            "flex gap-3 rounded-2xl border-2 p-3 text-[14px] leading-relaxed",
            a.kind === "next" ? "border-brand bg-brand-tint" : "border-line",
          )}
        >
          <span className="mt-0.5 inline-block size-4 shrink-0 rounded border-2 border-ink-soft/50 print:border-ink" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="mr-2 text-[12px] font-bold text-brand-strong">{ACTION_LABEL[a.kind]}</span>
            {a.text}
          </span>
          {a.required && (
            <span className="h-fit shrink-0 rounded-full bg-alert-soft px-2 py-0.5 text-[11px] font-bold text-alert">受け入れ前に必要</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function Scores({ scores, total }: { scores: Record<Category, number>; total: number }) {
  return (
    <div className="rounded-xl bg-sheet p-3">
      <div className="mb-2 flex justify-between text-[12px] text-ink-soft">
        <span>項目スコア（0〜10、大きいほど施設の負担が大きい）</span>
        <span>リスク点 {total} / 100</span>
      </div>
      {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
        <div key={c} className="mb-1.5 flex items-center gap-2 text-[13px]">
          <span className="w-20 shrink-0 text-ink-soft">{CATEGORY_LABELS[c]}</span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-line">
            <span className="block h-full rounded-full bg-brand" style={{ width: `${scores[c] * 10}%` }} />
          </span>
          <span className="w-6 text-right tabular-nums">{scores[c]}</span>
        </div>
      ))}
    </div>
  );
}

function DocumentDraft({ doc }: { doc: GeneratedDocument }) {
  const [copied, setCopied] = useState(false);
  return (
    <details data-print-open className="rounded-2xl border-2 border-line bg-paper print:border-0">
      <summary className="cursor-pointer px-4 py-3 text-[14px] font-bold">{doc.title}</summary>
      <div className="border-t border-line px-4 py-3">
        <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed">{doc.body}</pre>
        <Button
          variant="quiet"
          className="mt-3 min-h-9 text-[13px] print:hidden"
          onClick={async () => {
            await navigator.clipboard.writeText(doc.body);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "コピーしました" : "文面をコピー"}
        </Button>
      </div>
    </details>
  );
}

const SIGNAL_DOT: Record<RelationSignal, string> = { safe: "🟢", caution: "🟡", danger: "🔴" };

/** 判定2（カスハラ予測）を、判定1 と同じ大きさで出す */
const SIGNAL_MEANINGS: Record<RelationSignal, string> = {
  safe: "関係づくりで大きく気をつける点はない",
  caution: "入居前の説明と取り決めを丁寧に",
  danger: "受け入れ前に施設内で検討する",
};
function SignalBig({ risk }: { risk: RelationRisk }) {
  return (
    <div className="border-t border-line pt-4">
      <p className="mb-2 text-[12px] font-bold text-ink-soft">判定2　カスハラ発生予測</p>
      <div className="flex items-center gap-5">
        <span
          className="inline-flex size-24 shrink-0 flex-col items-center justify-center rounded-full border-4 shadow-card"
          style={{ background: SIGNAL_STYLE[risk.signal].bg, color: SIGNAL_STYLE[risk.signal].fg, borderColor: SIGNAL_STYLE[risk.signal].bar }}
          aria-hidden
        >
          <span className="text-[34px] leading-none font-bold">{risk.score}</span>
          <span className="mt-0.5 text-[11px] opacity-80">/ 100点</span>
        </span>
        <div>
          <p className="text-[20px] leading-snug font-bold" style={{ color: SIGNAL_STYLE[risk.signal].fg }}>
            {SIGNAL_LABELS[risk.signal]}
          </p>
          <p className="text-[14px] text-ink-soft">{SIGNAL_MEANINGS[risk.signal]}</p>
        </div>
        <span className="sr-only">
          カスハラ予測 {SIGNAL_LABELS[risk.signal]}（{risk.score}点）
        </span>
      </div>
    </div>
  );
}

/** こだわりの強さの色（弱は落ち着いた色、強はカスハラ予測の「危険」と同じ系統） */
const INSISTENCE_STYLE: Record<InsistenceLevel, { bg: string; fg: string }> = {
  low: { bg: SIGNAL_STYLE.safe.bg, fg: SIGNAL_STYLE.safe.fg },
  mid: { bg: SIGNAL_STYLE.caution.bg, fg: SIGNAL_STYLE.caution.fg },
  high: { bg: SIGNAL_STYLE.danger.bg, fg: SIGNAL_STYLE.danger.fg },
};

function InsistenceChip({ insistence }: { insistence: Insistence }) {
  const st = INSISTENCE_STYLE[insistence.level];
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="font-bold text-ink-soft">こだわりの強さ</span>
      <span className="rounded-full px-3 py-0.5 text-[14px] font-bold" style={{ background: st.bg, color: st.fg }}>
        {INSISTENCE_LABELS[insistence.level]}
      </span>
      <span className="text-mute">{insistenceText(insistence)}</span>
    </div>
  );
}

/** こだわりの強さの根拠。要望の一覧と、自由記入の量 */
function InsistenceDetail({ insistence }: { insistence: Insistence }) {
  const st = INSISTENCE_STYLE[insistence.level];
  return (
    <div className="mt-4 rounded-2xl border-2 border-line p-4">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <p className="text-[15px] font-bold">こだわりの強さ</p>
        <span className="rounded-full px-3 py-0.5 text-[15px] font-bold" style={{ background: st.bg, color: st.fg }}>
          {INSISTENCE_LABELS[insistence.level]}
        </span>
        <span className="text-[13px] text-ink-soft">{insistenceText(insistence)}</span>
      </div>
      {insistence.demands.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {insistence.demands.map((d) => (
            <li key={d} className="rounded-full bg-paper px-2.5 py-0.5 text-[13px]">
              {d}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-[13px] text-ink-soft">目立った要望はありませんでした。</p>
      )}
      <p className="text-[12px] leading-relaxed text-mute">
        要望1件につき1点（6点まで）と、自由記入の量（150文字以上で1点・400文字以上で2点・800文字以上で3点）の合計で、0〜1点が弱・2〜3点が中・4点以上が強です。
        カスハラ予測にどのくらい足すかは、受け入れ設定で選べます。
      </p>
    </div>
  );
}

function RelationDetail({ risk }: { risk: RelationRisk }) {
  return (
    <div id="relation-risk" className="scroll-mt-6 space-y-3">
      <div className="rounded-2xl bg-paper p-4">
        <div className="mb-2 flex items-baseline justify-between">
          <p className="text-[16px] font-bold">
            <span aria-hidden>{SIGNAL_DOT[risk.signal]}</span> {SIGNAL_LABELS[risk.signal]}
          </p>
          <p className="text-[14px]">
            <b className="text-[22px]">{risk.score}</b> / 100 点
          </p>
        </div>
        <div className="relative h-3 overflow-hidden rounded-full bg-line" aria-hidden>
          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${risk.score}%`, background: SIGNAL_STYLE[risk.signal].bar }} />
        </div>
        <p className="mt-1 flex justify-between text-[11px] text-mute">
          <span>🟢 安全（0〜29）</span>
          <span>🟡 注意（30〜59）</span>
          <span>🔴 危険（60〜）</span>
        </p>
      </div>
      {risk.factors.length === 0 ? (
        <p className="text-[14px] text-ink-soft">点数が付く記録はありませんでした。</p>
      ) : (
        <ul className="space-y-1.5">
          {risk.factors.map((f, i) => (
            <li key={i} className="flex gap-3 rounded-2xl border-2 border-line p-3 text-[14px] leading-relaxed">
              <span className="h-fit shrink-0 rounded-full bg-brand-tint px-2.5 py-0.5 text-[12px] font-bold text-brand-strong">{f.source}</span>
              <span className="min-w-0 flex-1">{f.text}</span>
              {f.points !== null && (
                <span className={cx("shrink-0 font-bold tabular-nums", f.points < 0 ? "text-grade-a" : "text-alert")}>
                  {f.points > 0 ? `+${f.points}` : f.points}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {risk.missing.map((m, i) => (
        <p key={i} className="text-[13px] text-ink-soft">
          ※ {m}
        </p>
      ))}
    </div>
  );
}
