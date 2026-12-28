"use client";
import { INSISTENCE_LABELS, insistenceText } from "@/lib/domain/insistence";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/lib/client/auth";
import type { JudgmentRecord } from "@/lib/domain/records";
import { SIGNAL_LABELS } from "@/lib/domain/relation";
import { buildReport, IMPACT_LABEL, type ReportAction } from "@/lib/domain/report";
import { CATEGORY_LABELS, GRADE_MEANINGS, type Category, type Grade, type PerceptionRow, type ReasonImpact } from "@/lib/domain/types";
import { SIGNAL_STYLE } from "./signalColors";
import { Button } from "./ui";

// 入居判定レポートの印刷・PDF（A4 横・2枚。表裏に印刷してもよい）。
// 施設の入居判定の会議で、これを見ながら話せるように、必要なことをすべて2枚に載せる。
// 1枚目: 判定・状態・カスハラ予測・ご家族の認識との比較・受け入れ前のチェックポイント
// 2枚目: 面談でご家族に確認すること・事前にご家族に伝えるべき点・問題点（すべて）・そのほかのやること・ご家族の希望

const GRADE_COLORS: Record<Grade, string> = { A: "#2f7d55", B: "#5e8c1f", C: "#b07d06", D: "#c8452b", E: "#9b2f3f" };

const IMPACT_COLORS: Record<ReasonImpact, string> = { knockout: "#b8321f", review: "#b07d06", high: "#c2550f", medium: "#e08a43", condition: "#7d6c60" };
const FAMILY = "#2f6fb5";
const ACTUAL = "#c2550f";
const ACTION_LABEL: Record<ReportAction["kind"], string> = {
  resolve: "解消",
  prepare: "準備",
  explain: "説明",
  relation: "関係づくり",
  document: "書類",
  next: "次の対応",
};
const dateJa = (iso: string) => new Date(iso).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" });

/** 「レポートを印刷・PDFで保存」ボタンと見本の画面 */
export function JudgmentPrintButton({ record, residentName }: { record: JudgmentRecord; residentName: string }) {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  const props = { record, residentName, facilityName: me?.facilityName ?? "" };

  return (
    <>
      <Button variant="quiet" className="min-h-9 px-4 text-[13px] print:hidden" onClick={() => setOpen(true)}>
        レポートを印刷・PDFで保存
      </Button>
      {open && (
        <>
          <div role="dialog" aria-modal="true" aria-label="入居判定レポート" className="fixed inset-0 z-50 overflow-y-auto bg-ink/40 p-4 backdrop-blur-sm print:hidden">
            <div className="mx-auto max-w-[1180px] rounded-3xl bg-paper p-5 shadow-card sm:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[18px] font-bold">入居判定レポート（A4 横・2枚）</h2>
                  <p className="text-[13px] text-ink-soft">
                    A4 横で印刷します（両面印刷にすると1枚の表裏になります）。PDF にするときは送信先を「PDFに保存」にします。施設内の資料です。ご家族には渡さないでください。
                  </p>
                </div>
                <Button onClick={() => window.print()}>印刷・PDFに保存</Button>
                <Button variant="quiet" onClick={() => setOpen(false)}>
                  閉じる
                </Button>
              </div>
              <div className="mt-4 space-y-4 overflow-x-auto rounded-2xl bg-line/60 p-3 sm:p-5">
                <div className="mx-auto w-[297mm] bg-white shadow-card max-sm:[zoom:0.3] sm:max-lg:[zoom:0.55] lg:[zoom:0.8]">
                  <SummaryPage {...props} />
                </div>
                <div className="mx-auto w-[297mm] bg-white shadow-card max-sm:[zoom:0.3] sm:max-lg:[zoom:0.55] lg:[zoom:0.8]">
                  <DetailPage {...props} />
                </div>
              </div>
            </div>
          </div>
          {createPortal(
            <div className="report-print hidden print:block">
              <SummaryPage {...props} />
              <DetailPage {...props} />
            </div>,
            document.body,
          )}
        </>
      )}
    </>
  );
}

type PageProps = { record: JudgmentRecord; residentName: string; facilityName: string };

function Header({ record, residentName, facilityName, sub }: PageProps & { sub: string }) {
  return (
    <header className="flex items-center gap-[5mm] rounded-b-[4mm] bg-gradient-to-r from-[#e8762c] to-[#c2550f] px-[8mm] py-[4mm] text-white">
      <span className="rounded-[3mm] bg-white px-[3mm] py-[1.5mm]">
        {/* eslint-disable-next-line @next/next/no-img-element -- 印刷用 */}
        <img src="/logo.png" alt="HotaLink" className="h-[9mm] w-auto" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[18pt] leading-tight font-bold tracking-wider">
          入居判定レポート<span className="ml-[3mm] text-[10pt] font-normal opacity-90">{sub}</span>
        </p>
        <div className="mt-[1.5mm] flex flex-wrap gap-[2mm] text-[8.5pt]">
          <Chip label="入居希望者">{residentName} 様</Chip>
          {facilityName && <Chip label="施設">{facilityName}</Chip>}
          <Chip label="判定日">{dateJa(record.createdAt)}</Chip>
          <Chip label="受け入れ設定">v{record.settingsVersion}</Chip>
        </div>
      </div>
      <span className="self-start rounded-[1mm] border border-white/70 px-[1.5mm] text-[7pt] tracking-wider">施設内資料・取扱注意</span>
    </header>
  );
}

function Chip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex overflow-hidden rounded-[1.5mm] bg-white/15">
      <span className="bg-white px-[2mm] font-bold text-[#c2550f]">{label}</span>
      <span className="px-[2mm]">{children}</span>
    </span>
  );
}

function Card({ title, children, className = "", accent = "#c2550f" }: { title: string; children: React.ReactNode; className?: string; accent?: string }) {
  return (
    <section className={`flex min-h-0 flex-col overflow-hidden rounded-[3mm] border border-[#efe2d4] bg-white p-[3.5mm] ${className}`}>
      <h3 className="mb-[2mm] flex items-center gap-[2mm] text-[10.5pt] font-bold">
        <span className="h-[4mm] w-[1.2mm] rounded-full" style={{ background: accent }} />
        {title}
      </h3>
      {children}
    </section>
  );
}

function Footer({ page }: { page: number }) {
  return (
    <footer className="mt-auto flex justify-between px-[8mm] pt-[2mm] text-[7pt] text-[#8a7a6e]">
      <span>判定と点数は HotaLink の決まったルールで計算したものです（AI は資料の読み取りと自由記述の抜き書きだけを行います）。受け入れの最終判断は施設が行ってください。</span>
      <span>{page} / 2</span>
    </footer>
  );
}

const sheet = "flex h-[210mm] w-[297mm] flex-col overflow-hidden bg-[#fffaf4] pb-[4mm] text-[8.5pt] leading-[1.55] text-[#3b302a] [break-after:page] [page:report-sheet]";

// ---------- 1枚目: 判定とまとめ ----------

function SummaryPage(props: PageProps) {
  const r = props.record.result;
  const report = buildReport(r);
  const color = GRADE_COLORS[r.grade];
  // ご家族に説明すること（explain）は「事前に伝えるべき点」に詳しく出すので、ここでは重ねて出さない
  const required = report.actions.filter((a) => a.required && a.kind !== "next" && a.kind !== "explain");
  const snapshot = r.snapshot;
  const rel = r.relation;

  return (
    <article className={sheet}>
      <Header {...props} sub="1　判定とまとめ" />
      <div className="grid min-h-0 flex-1 grid-cols-[78mm_minmax(0,1fr)_92mm] grid-rows-[minmax(0,1.25fr)_minmax(0,1fr)] gap-[4mm] px-[8mm] pt-[4mm]">
        {/* 判定結果 */}
        <Card title="判定1　医療・介護面の受け入れ">
          <div className="flex items-center gap-[4mm]">
            <span className="flex size-[24mm] shrink-0 items-center justify-center rounded-full text-[38pt] leading-none font-bold text-white " style={{ background: color }}>
              {r.grade}
            </span>
            <div>
              <p className="text-[13pt] leading-snug font-bold" style={{ color }}>
                {GRADE_MEANINGS[r.grade].meaning}
              </p>
              <p className="text-[8pt] text-[#6b5a4e]">次の対応：{GRADE_MEANINGS[r.grade].next}</p>
            </div>
          </div>
          <p className="mt-[2.5mm] line-clamp-4 font-bold">{report.headline}</p>
          <div className="mt-auto space-y-[1.5mm] pt-[2mm]">
            <p className="text-[7.5pt] font-bold text-[#6b5a4e]">項目ごとの負担（0〜10）</p>
            {(Object.keys(CATEGORY_LABELS) as Category[]).map((c) => (
              <Bar key={c} label={CATEGORY_LABELS[c]} value={r.categoryScores[c]} max={10} color={r.categoryScores[c] >= 6 ? "#c8452b" : r.categoryScores[c] >= 3 ? "#e08a43" : "#5e8c1f"} />
            ))}
            <p className="flex items-baseline justify-between border-t border-[#efe2d4] pt-[1.5mm]">
              <span className="font-bold">総合リスク点</span>
              <span>
                <b className="text-[14pt]">{r.riskScore}</b> / 100
              </span>
            </p>
          </div>
        </Card>

        {/* ご本人の状態と問題点 */}
        <Card title="ご本人の状態と、主な問題点">
          {snapshot ? (
            <dl className="grid grid-cols-[30mm_minmax(0,1fr)] gap-x-[2mm] gap-y-[0.4mm]">
              {snapshot.facts.map((f) => (
                <div key={f.label} className="contents">
                  <dt className="text-[7.5pt] text-[#7d6c60]">{f.label}</dt>
                  <dd className="line-clamp-1 font-bold">{f.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-[#7d6c60]">この判定には状態のまとめがありません。もう一度判定すると表示されます。</p>
          )}
          <ul className="mt-[2.5mm] space-y-[1.2mm] border-t border-[#efe2d4] pt-[2mm]">
            {report.problems.slice(0, 4).map((p, i) => (
              <li key={i} className="flex gap-[2mm]">
                <Badge color={IMPACT_COLORS[p.impact]}>{IMPACT_LABEL[p.impact]}</Badge>
                <span className="line-clamp-1 min-w-0">{p.text}</span>
              </li>
            ))}
            {report.problems.length === 0 && <li className="text-[#7d6c60]">大きな問題は見つかりませんでした。</li>}
            {report.problems.length > 4 && <li className="text-[7.5pt] text-[#7d6c60]">ほか {report.problems.length - 4} 件（2枚目）</li>}
          </ul>
        </Card>

        {/* カスハラ予測 */}
        <Card title="判定2　カスハラ発生予測" accent={rel ? SIGNAL_STYLE[rel.signal].bar : "#c2550f"}>
          {rel ? (
            <>
              <div className="flex items-end gap-[3mm]">
                <span
                  className="rounded-full border-[0.5mm] px-[3mm] py-[0.3mm] text-[10pt] font-bold"
                  style={{ background: SIGNAL_STYLE[rel.signal].bg, color: SIGNAL_STYLE[rel.signal].fg, borderColor: SIGNAL_STYLE[rel.signal].bar }}
                >
                  {SIGNAL_LABELS[rel.signal]}
                </span>
                <span className="ml-auto">
                  <b className="text-[20pt] leading-none">{rel.score}</b> / 100 点
                </span>
              </div>
              <Gauge score={rel.score} />
              {r.insistence && (
                <p className="mt-[1.5mm] flex items-center gap-[2mm] rounded-[1.5mm] bg-[#fff7ef] px-[2mm] py-[0.8mm]">
                  <span className="font-bold">こだわりの強さ</span>
                  <span
                    className="rounded-full px-[2.2mm] text-[9pt] font-bold"
                    style={{
                      background: SIGNAL_STYLE[r.insistence.level === "high" ? "danger" : r.insistence.level === "mid" ? "caution" : "safe"].bg,
                      color: SIGNAL_STYLE[r.insistence.level === "high" ? "danger" : r.insistence.level === "mid" ? "caution" : "safe"].fg,
                    }}
                  >
                    {INSISTENCE_LABELS[r.insistence.level]}
                  </span>
                  <span className="text-[7.5pt] text-[#6b5a4e]">{insistenceText(r.insistence)}</span>
                </p>
              )}
              <ul className="mt-[2mm] space-y-[1mm]">
                {rel.factors
                  .filter((f) => f.points !== null && f.points !== 0)
                  .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))
                  .slice(0, r.insistence ? 4 : 5)
                  .map((f, i) => (
                    <li key={i} className="flex items-start gap-[2mm]">
                      <span className="shrink-0 rounded-[1mm] bg-[#fff2e6] px-[1.2mm] text-[7pt] font-bold text-[#c2550f]">{f.source}</span>
                      <span className="line-clamp-2 min-w-0 flex-1">{f.text}</span>
                      <b className={`shrink-0 tabular-nums ${(f.points ?? 0) < 0 ? "text-[#2f7d55]" : "text-[#b8321f]"}`}>
                        {(f.points ?? 0) > 0 ? `+${f.points}` : f.points}
                      </b>
                    </li>
                  ))}
              </ul>
              {rel.missing.length > 0 && <p className="mt-auto pt-[1mm] text-[7pt] text-[#7d6c60]">※ {rel.missing.join("／")}</p>}
            </>
          ) : (
            <p className="text-[#7d6c60]">この判定にはカスハラ予測がありません。</p>
          )}
        </Card>

        {/* ご家族の認識と資料 */}
        <Card title="ご家族の認識と、資料の比較" className="col-span-2" accent={FAMILY}>
          {snapshot && snapshot.perception.length > 0 ? (
            <>
              <div className="mb-[1.5mm] flex flex-wrap items-center gap-x-[5mm] text-[7.5pt]">
                <Legend color={FAMILY} label="ご家族の答え" />
                <Legend color={ACTUAL} label="資料・面談" />
                <span className="text-[#7d6c60]">右ほど重い状態です。オレンジが青より右にあるほど、ご家族は軽く見ています。</span>
                {r.gaps.length > 0 && (
                  <span className="ml-auto font-bold">
                    事前に説明すべき点：大 <span className="text-[#b8321f]">{r.gaps.filter((g) => g.level === "大").length}</span> 件・中{" "}
                    {r.gaps.filter((g) => g.level === "中").length} 件（2枚目）
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col justify-around">
                {snapshot.perception.map((p) => (
                  <PerceptionLine key={p.item} row={p} />
                ))}
              </div>
            </>
          ) : (
            <p className="text-[#7d6c60]">{r.surveyAnswered ? "この判定には比較できる回答がありません（以前のアンケート、またはもう一度判定すると表示されます）。" : "家族アンケートの回答がまだありません。回答が届いたら、もう一度判定してください。"}</p>
          )}
        </Card>

        {/* 受け入れ前のチェックポイント */}
        <Card title="受け入れ前のチェックポイント" accent="#2f7d55">
          {required.length === 0 && !r.gaps.some((g) => g.level === "大") ? (
            <p className="text-[#7d6c60]">受け入れ前に必ず片づけることはありません。</p>
          ) : (
            <ul className="space-y-[1.2mm]">
              {required.slice(0, 4).map((a, i) => (
                <li key={i} className="flex gap-[2mm]">
                  <span className="mt-[0.6mm] size-[3.2mm] shrink-0 rounded-[0.6mm] border-[0.4mm] border-[#2f7d55]" />
                  <span className="line-clamp-2 min-w-0">
                    <b className="mr-[1mm] text-[7.5pt] text-[#2f7d55]">{ACTION_LABEL[a.kind]}</b>
                    {a.text}
                  </span>
                </li>
              ))}
              {r.gaps.some((g) => g.level === "大") && (
                <li className="flex gap-[2mm] font-bold text-[#b8321f]">
                  <span className="mt-[0.6mm] size-[3.2mm] shrink-0 rounded-[0.6mm] border-[0.4mm] border-[#b8321f]" />
                  事前にご家族に伝えるべき点「大」{r.gaps.filter((g) => g.level === "大").length}件を、入居前に説明する（2枚目）
                </li>
              )}
              {required.length > 4 && <li className="text-[7.5pt] text-[#7d6c60]">ほか {required.length - 4} 件（2枚目）</li>}
            </ul>
          )}
          {r.documents.length > 0 && (
            <p className="mt-auto border-t border-[#efe2d4] pt-[1.5mm] text-[7.5pt]">
              <b>用意する書類：</b>
              {r.documents.map((d) => d.title).join("、")}
            </p>
          )}
        </Card>
      </div>
      <Footer page={1} />
    </article>
  );
}

// ---------- 2枚目: 確認と説明 ----------

function DetailPage(props: PageProps) {
  const r = props.record.result;
  const report = buildReport(r);
  const snapshot = r.snapshot;
  // 1枚目に出しきれなかった「受け入れ前に必要」と、そのほかのやること（説明は「事前に伝えるべき点」に出す）
  const required = report.actions.filter((a) => a.required && a.kind !== "next" && a.kind !== "explain");
  const others = [...required.slice(4), ...report.actions.filter((a) => (!a.required || a.kind === "next") && a.kind !== "explain")];
  return (
    <article className={sheet}>
      <Header {...props} sub="2　確認と説明" />
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-[4mm] px-[8mm] pt-[4mm]">
        {/* 面談で確認すること */}
        <Card title="面談でご家族に確認すること" accent={FAMILY}>
          {snapshot?.checklist ? (
            <>
              <ol className="space-y-[1.2mm]">
                {snapshot.checklist.slice(0, 10).map((c, i) => (
                  <li key={i} className="flex gap-[2mm]">
                    <span className="mt-[0.3mm] flex size-[4mm] shrink-0 items-center justify-center rounded-full text-[7pt] font-bold text-white" style={{ background: FAMILY }}>
                      {i + 1}
                    </span>
                    <span className="line-clamp-3 min-w-0">{c}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-[1.5mm] text-[7.5pt] text-[#7d6c60]">
                {snapshot.interviewedAt ? `家族面談：${dateJa(snapshot.interviewedAt)} に記録` : "家族面談はまだ記録されていません"}
              </p>
            </>
          ) : (
            <p className="text-[#7d6c60]">この判定には記録がありません。もう一度判定すると表示されます。</p>
          )}
          {(r.wishes.length > 0 || props.record.pastExperienceSummary) && (
            <div className="mt-auto border-t border-[#efe2d4] pt-[1.5mm] text-[8pt]">
              <p className="mb-[0.5mm] font-bold text-[#6b5a4e]">ご家族の希望・記録</p>
              <ul className="space-y-[0.4mm]">
                {props.record.pastExperienceSummary && <li className="line-clamp-2">記述の要約：{props.record.pastExperienceSummary}</li>}
                {r.wishes.slice(0, 4).map((w, i) => (
                  <li key={i} className="line-clamp-1">
                    ・{w}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {/* 事前に伝えるべき点 */}
        <Card title="事前にご家族に伝えるべき点" accent="#b8321f">
          {r.gaps.length === 0 ? (
            <p className="text-[#7d6c60]">{r.surveyAnswered ? "目立ったずれはありませんでした。" : "家族アンケートの回答がまだありません。回答が届いたら、もう一度判定してください。"}</p>
          ) : (
            <ul className="space-y-[1.4mm]">
              {r.gaps.slice(0, 8).map((g, i) => (
                <li key={i} className="flex gap-[2mm]">
                  <Badge color={g.level === "大" ? "#b8321f" : g.level === "中" ? "#e08a43" : "#7d6c60"}>{g.level}</Badge>
                  <span className="line-clamp-4 min-w-0">{g.explain}</span>
                </li>
              ))}
              {r.gaps.length > 8 && <li className="text-[7.5pt] text-[#7d6c60]">ほか {r.gaps.length - 8} 件は画面のレポートで確認してください</li>}
            </ul>
          )}
        </Card>


        {/* 問題点（すべて）とそのほかのやること */}
        <div className="flex min-h-0 flex-col gap-[4mm]">
          <Card title="問題点（すべて）">
            <ul className="space-y-[1.1mm]">
              {report.problems.slice(0, 7).map((p, i) => (
                <li key={i} className="flex gap-[2mm]">
                  <Badge color={IMPACT_COLORS[p.impact]}>{IMPACT_LABEL[p.impact]}</Badge>
                  <span className="line-clamp-2 min-w-0">{p.text}</span>
                </li>
              ))}
              {report.problems.length === 0 && <li className="text-[#7d6c60]">大きな問題は見つかりませんでした。</li>}
            </ul>
          </Card>
          <Card title="そのほかのやること" accent="#2f7d55" className="flex-1">
            <ul className="space-y-[1mm]">
              {others.slice(0, 7).map((a, i) => (
                <li key={i} className="flex gap-[2mm]">
                  <span className={`mt-[0.6mm] size-[3.2mm] shrink-0 rounded-[0.6mm] border-[0.4mm] ${a.required ? "border-[#b8321f]" : "border-[#2f7d55]"}`} />
                  <span className="line-clamp-2 min-w-0">
                    <b className="mr-[1mm] text-[7.5pt] text-[#2f7d55]">{ACTION_LABEL[a.kind]}</b>
                    {a.text}
                  </span>
                </li>
              ))}
              {others.length === 0 && <li className="text-[#7d6c60]">ありません。</li>}
            </ul>
          </Card>
        </div>
      </div>
      <Footer page={2} />
    </article>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  return (
    <div className="grid grid-cols-[17mm_minmax(0,1fr)_7mm] items-center gap-[2mm]">
      <span className="text-[7.5pt]">{label}</span>
      <span className="relative h-[2.6mm] overflow-hidden rounded-full bg-[#f0e2d3]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(value / max) * 100}%`, background: color }} />
      </span>
      <b className="text-right tabular-nums">{value}</b>
    </div>
  );
}

function Gauge({ score }: { score: number }) {
  return (
    <div className="mt-[2mm]">
      <div className="relative h-[3mm] overflow-hidden rounded-full">
        <div className="absolute inset-0 flex">
          <span className="w-[30%] bg-[#cfe7d8]" />
          <span className="w-[30%] bg-[#f6e3b4]" />
          <span className="w-[40%] bg-[#f1cdd2]" />
        </div>
      </div>
      <div className="relative h-[3mm]">
        <span className="absolute -top-[4.6mm] h-[6mm] w-[1mm] -translate-x-1/2 rounded-full bg-[#3b302a]" style={{ left: `${Math.min(100, Math.max(0, score))}%` }} />
      </div>
      <p className="flex justify-between text-[6.5pt] text-[#7d6c60]">
        <span>安全 0〜29</span>
        <span>注意 30〜59</span>
        <span>危険 60〜</span>
      </p>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-[1mm]">
      <span className="size-[2.6mm] rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}

function PerceptionLine({ row }: { row: PerceptionRow }) {
  const pos = (v: number) => `${(v / row.max) * 100}%`;
  const gap = row.actualLevel - row.familyLevel;
  const left = Math.min(row.familyLevel, row.actualLevel);
  const width = Math.abs(gap);
  return (
    <div className="grid grid-cols-[20mm_12mm_minmax(0,1fr)_14mm_62mm] items-center gap-[2mm]">
      <b>{row.item}</b>
      <span className="text-right text-[6.5pt] text-[#7d6c60]">{row.ends[0]}</span>
      <span className="relative h-[4.5mm]">
        <span className="absolute top-1/2 right-0 left-0 h-[0.4mm] -translate-y-1/2 bg-[#e3d4c4]" />
        {Array.from({ length: row.max + 1 }, (_, i) => (
          <span key={i} className="absolute top-1/2 h-[1.6mm] w-[0.3mm] -translate-y-1/2 bg-[#d6c3b0]" style={{ left: pos(i) }} />
        ))}
        {width > 0 && (
          <span
            className="absolute top-1/2 h-[1.4mm] -translate-y-1/2 rounded-full"
            style={{ left: pos(left), width: `${(width / row.max) * 100}%`, background: gap > 0 ? "rgba(184,50,31,0.25)" : "rgba(47,111,181,0.2)" }}
          />
        )}
        {gap === 0 ? (
          <Dot left={pos(row.actualLevel)} background={`linear-gradient(90deg, ${FAMILY} 50%, ${ACTUAL} 50%)`} />
        ) : (
          <>
            <Dot left={pos(row.familyLevel)} background={FAMILY} />
            <Dot left={pos(row.actualLevel)} background={ACTUAL} />
          </>
        )}
      </span>
      <span className="text-[6.5pt] leading-tight text-[#7d6c60]">{row.ends[1]}</span>
      <span className="min-w-0 text-[6.8pt] leading-[1.35]">
        <span className="block truncate" style={{ color: FAMILY }}>
          ご家族：{row.family}
        </span>
        <span className="block truncate" style={{ color: ACTUAL }}>
          資料：{row.actual}
          {gap >= 2 && <b className="ml-[1.5mm] rounded-full bg-[#b8321f] px-[1.2mm] text-white">ずれ大</b>}
          {gap === 0 && <span className="ml-[1.5mm] text-[#2f7d55]">一致</span>}
        </span>
      </span>
    </div>
  );
}

function Dot({ left, background }: { left: string; background: string }) {
  return <span className="absolute top-1/2 size-[3.6mm] -translate-x-1/2 -translate-y-1/2 rounded-full border-[0.6mm] border-white shadow-[0_0_0_0.3mm_rgba(0,0,0,0.15)]" style={{ left, background }} />;
}

function Badge({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="h-fit shrink-0 rounded-full px-[1.6mm] text-[7pt] font-bold whitespace-nowrap text-white" style={{ background: color }}>
      {children}
    </span>
  );
}
