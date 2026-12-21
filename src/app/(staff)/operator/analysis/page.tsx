"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Notice, cx } from "@/components/ui";
import { SIGNAL_STYLE } from "@/components/signalColors";
import { useAuth } from "@/lib/client/auth";
import {
  DECISION_LABELS,
  TROUBLE_KINDS,
  TROUBLE_LABELS,
  type FacilityStats,
  type OutcomeDecision,
  type OutcomeTrouble,
  type PilotAnalysis,
  type Ranked,
} from "@/lib/domain/pilot";
import { SIGNAL_LABELS, type RelationSignal } from "@/lib/domain/relation";
import type { Grade } from "@/lib/domain/types";

const GRADES: Grade[] = ["A", "B", "C", "D", "E"];
const SIGNALS: RelationSignal[] = ["safe", "caution", "danger"];
const DECISIONS: OutcomeDecision[] = ["accepted", "declined", "withdrawn", "pending"];
const TROUBLES: OutcomeTrouble[] = ["none", "minor", "major"];
const GRADE_COLOR: Record<Grade, string> = {
  A: "text-grade-a",
  B: "text-grade-b",
  C: "text-grade-c",
  D: "text-grade-d",
  E: "text-grade-e",
};
const SHORT_DECISION: Record<OutcomeDecision, string> = {
  accepted: "受け入れ",
  declined: "お断り",
  withdrawn: "辞退",
  pending: "未定",
};
const SHORT_TROUBLE: Record<OutcomeTrouble, string> = { none: "なし", minor: "小", major: "大" };

const pct = (n: number, d: number) => (d === 0 ? "—" : `${Math.round((n / d) * 100)}%`);

/** 運営者向け: パイロット施設（実証導入）の結果の分析。入居者の名前は出さない */
export default function PilotAnalysisPage() {
  const { api, me } = useAuth();
  const [data, setData] = useState<PilotAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me?.operator) return;
    api<PilotAnalysis>("/api/operator/analysis")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "読み込めませんでした"));
  }, [api, me?.operator]);

  if (me && !me.operator) return <Notice tone="alert">この画面は運営者だけが使えます。</Notice>;
  if (error) return <Notice tone="alert">{error}</Notice>;
  if (!data) return <p className="text-mute">読み込み中…</p>;

  const t = data.total;
  return (
    <div className="max-w-6xl">
      <h1 className="mb-1 text-[24px] font-bold">パイロット分析</h1>
      <p className="mb-6 text-[14px] text-ink-soft">
        施設管理で「パイロット施設」の印を付けた施設だけを集計しています。入居者の名前は出しません。判定は、それぞれの入居者の最新の判定を使っています。
      </p>

      {data.facilities.length === 0 ? (
        <Notice>パイロット施設がまだありません。施設管理の画面で、施設に「パイロット施設（実証導入）」の印を付けてください。</Notice>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="パイロット施設" value={`${data.facilities.length}`} unit="施設" />
            <Stat label="登録した入居者" value={`${t.residents}`} unit="人" />
            <Stat label="判定した" value={`${t.judged}`} unit="人" />
            <Stat label="アンケート回答" value={`${t.surveyAnswered}`} unit="人" sub={pct(t.surveyAnswered, t.residents)} />
            <Stat label="結果を入力済み" value={`${t.withOutcome}`} unit="人" sub={pct(t.withOutcome, t.judged)} />
          </div>

          <Card title="施設ごとの判定結果">
            <FacilityTable rows={[...data.facilities, t]} />
          </Card>

          <Card
            title="判定が当たったか"
            note="施設が入力した「その後の結果」と、HotaLink の判定を比べます。結果が入力された人だけを数えています。"
          >
            <Findings data={data} />
            <div className="grid gap-6 lg:grid-cols-2">
              <Matrix
                title="判定1（受け入れ判定）× 施設の判断"
                rows={GRADES.map((g) => ({ key: g, label: <span className={cx("font-bold", GRADE_COLOR[g])}>{g}</span> }))}
                cols={DECISIONS.map((d) => ({ key: d, label: SHORT_DECISION[d] }))}
                get={(g, d) => data.gradeByDecision[g as Grade][d as OutcomeDecision]}
              />
              <Matrix
                title="判定2（カスハラ予測）× 入居後のトラブル（受け入れた人）"
                rows={SIGNALS.map((s) => ({ key: s, label: <SignalDot s={s} /> }))}
                cols={TROUBLES.map((x) => ({ key: x, label: `トラブル${SHORT_TROUBLE[x]}` }))}
                get={(s, x) => data.signalByTrouble[s as RelationSignal][x as OutcomeTrouble]}
                rowRate={(row) => `大 ${pct(row.major, row.none + row.minor + row.major)}`}
              />
              <Matrix
                title="判定1（受け入れ判定）× 入居後のトラブル（受け入れた人）"
                rows={GRADES.map((g) => ({ key: g, label: <span className={cx("font-bold", GRADE_COLOR[g])}>{g}</span> }))}
                cols={TROUBLES.map((x) => ({ key: x, label: `トラブル${SHORT_TROUBLE[x]}` }))}
                get={(g, x) => data.gradeByTrouble[g as Grade][x as OutcomeTrouble]}
                rowRate={(row) => `大 ${pct(row.major, row.none + row.minor + row.major)}`}
              />
              <div>
                <p className="mb-2 text-[14px] font-bold">入居後のトラブルの種類（受け入れた人）</p>
                <RankList items={data.troubleKinds} empty="まだ入力がありません" />
              </div>
            </div>
          </Card>

          <Card title="よく出る問題点" note="同じ人の中で同じものは1回と数えています。（ ）内は判定した人のうちの割合です。">
            <div className="grid gap-6 lg:grid-cols-3">
              <div>
                <p className="mb-2 text-[14px] font-bold">受け入れ判定の問題点</p>
                <RankList items={data.topReasons} of={t.judged} />
              </div>
              <div>
                <p className="mb-2 text-[14px] font-bold">カスハラ予測で点が付いた要因</p>
                <RankList items={data.topRelationFactors} of={t.judged} />
              </div>
              <div>
                <p className="mb-2 text-[14px] font-bold">ご家族が実際より軽く見ていた項目</p>
                <RankList items={data.topPerceptionGaps} of={t.judged} />
              </div>
            </div>
          </Card>

          <Card title="1人ずつの結果" note="名前は出さず、番号・年代・要介護度だけを出しています。判定した日の新しい順です。">
            <CaseTable data={data} />
          </Card>
        </div>
      )}
    </div>
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl bg-sheet p-5 shadow-card sm:p-6">
      <h2 className="text-[18px] font-bold">{title}</h2>
      {note && <p className="mt-1 text-[13px] text-ink-soft">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-sheet p-4 shadow-card">
      <p className="text-[12px] font-bold text-ink-soft">{label}</p>
      <p className="mt-1 text-[26px] leading-none font-bold tabular-nums">
        {value}
        <span className="ml-1 text-[13px] font-normal text-mute">{unit}</span>
      </p>
      {sub && <p className="mt-1 text-[12px] text-mute">{sub}</p>}
    </div>
  );
}

function SignalDot({ s }: { s: RelationSignal }) {
  const st = SIGNAL_STYLE[s];
  return (
    <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: st.fg }}>
      <span className="size-3 rounded-full" style={{ background: st.bar }} aria-hidden />
      {SIGNAL_LABELS[s]}
    </span>
  );
}

const th = "px-2 py-1.5 text-left text-[12px] font-bold text-ink-soft whitespace-nowrap";
const td = "px-2 py-1.5 text-[14px] tabular-nums whitespace-nowrap";

function FacilityTable({ rows }: { rows: FacilityStats[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>施設</th>
            <th className={th}>登録</th>
            <th className={th}>判定</th>
            <th className={th}>回答</th>
            <th className={th}>結果</th>
            {GRADES.map((g) => (
              <th key={g} className={cx(th, "text-center", GRADE_COLOR[g])}>
                {g}
              </th>
            ))}
            {SIGNALS.map((s) => (
              <th key={s} className={cx(th, "text-center")} style={{ color: SIGNAL_STYLE[s].fg }}>
                {SIGNAL_LABELS[s]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id || "total"} className={cx("border-b border-line/60", !r.id && "bg-paper font-bold")}>
              <td className={cx(td, "max-w-56 truncate")}>{r.name}</td>
              <td className={td}>{r.residents}</td>
              <td className={td}>{r.judged}</td>
              <td className={td}>{r.surveyAnswered}</td>
              <td className={td}>{r.withOutcome}</td>
              {GRADES.map((g) => (
                <td key={g} className={cx(td, "text-center")}>
                  {r.grades[g] || <span className="text-mute">·</span>}
                </td>
              ))}
              {SIGNALS.map((s) => (
                <td key={s} className={cx(td, "text-center")}>
                  {r.signals[s] || <span className="text-mute">·</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Matrix({
  title,
  rows,
  cols,
  get,
  rowRate,
}: {
  title: string;
  rows: { key: string; label: ReactNode }[];
  cols: { key: string; label: string }[];
  get: (row: string, col: string) => number;
  rowRate?: (row: Record<string, number>) => string;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => cols.map((c) => get(r.key, c.key))));
  return (
    <div>
      <p className="mb-2 text-[14px] font-bold">{title}</p>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-line">
            <th className={th} />
            {cols.map((c) => (
              <th key={c.key} className={cx(th, "text-center")}>
                {c.label}
              </th>
            ))}
            {rowRate && <th className={cx(th, "text-right")}>割合</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const values = Object.fromEntries(cols.map((c) => [c.key, get(r.key, c.key)]));
            return (
              <tr key={r.key} className="border-b border-line/60">
                <td className={td}>{r.label}</td>
                {cols.map((c) => {
                  const v = values[c.key];
                  return (
                    <td key={c.key} className={cx(td, "text-center")}>
                      <span
                        className="inline-block min-w-9 rounded-md px-1.5 py-0.5"
                        style={v ? { background: `rgb(240 138 60 / ${0.12 + (v / max) * 0.45})` } : undefined}
                      >
                        {v || <span className="text-mute">·</span>}
                      </span>
                    </td>
                  );
                })}
                {rowRate && <td className={cx(td, "text-right text-[12px] text-ink-soft")}>{rowRate(values)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 表から読み取れることを、数字の文で出す（判断は運営者がする） */
function Findings({ data }: { data: PilotAnalysis }) {
  const lines: string[] = [];
  const s = data.signalByTrouble;
  const sum = (r: Record<OutcomeTrouble, number>) => r.none + r.minor + r.major;
  const risky = { major: s.danger.major + s.caution.major, all: sum(s.danger) + sum(s.caution) };
  if (sum(s.safe) + risky.all > 0) {
    lines.push(
      `受け入れた人の「大きなトラブル」の割合：カスハラ予測が「安全」だった人 ${pct(s.safe.major, sum(s.safe))}（${sum(s.safe)}人中${s.safe.major}人）／「注意・危険」だった人 ${pct(risky.major, risky.all)}（${risky.all}人中${risky.major}人）`,
    );
  }
  const g = data.gradeByDecision;
  const ab = GRADES.slice(0, 2).reduce((n, k) => n + g[k].accepted + g[k].declined, 0);
  const abAccepted = g.A.accepted + g.B.accepted;
  const de = g.D.accepted + g.D.declined + g.E.accepted + g.E.declined;
  const deDeclined = g.D.declined + g.E.declined;
  if (ab + de > 0) {
    lines.push(
      `施設の判断との一致：判定 A・B で受け入れた ${pct(abAccepted, ab)}（${ab}人中${abAccepted}人）／判定 D・E でお断りした ${pct(deDeclined, de)}（${de}人中${deDeclined}人）※辞退・未定を除く`,
    );
  }
  if (lines.length === 0) {
    return <p className="mb-4 rounded-2xl bg-paper px-4 py-3 text-[14px] text-ink-soft">まだ「その後の結果」が入力されていません。</p>;
  }
  return (
    <ul className="mb-5 space-y-1.5 rounded-2xl bg-paper px-4 py-3 text-[14px]">
      {lines.map((l) => (
        <li key={l}>・{l}</li>
      ))}
      <li className="text-[12px] text-mute">人数が少ないうちは、割合が大きく動きます。</li>
    </ul>
  );
}

function RankList({ items, of, empty = "まだありません" }: { items: Ranked[]; of?: number; empty?: string }) {
  if (items.length === 0) return <p className="text-[13px] text-mute">{empty}</p>;
  const max = items[0].count;
  return (
    <ol className="space-y-2">
      {items.map((it) => (
        <li key={it.text} className="text-[13px] leading-snug">
          <div className="flex gap-2">
            <span className="min-w-0 flex-1">{it.text}</span>
            <span className="shrink-0 font-bold tabular-nums">
              {it.count}人{of ? <span className="ml-1 font-normal text-mute">（{pct(it.count, of)}）</span> : null}
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-paper">
            <div className="h-full rounded-full bg-brand" style={{ width: `${(it.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

function CaseTable({ data }: { data: PilotAnalysis }) {
  if (data.cases.length === 0) return <p className="text-[13px] text-mute">まだ入居者が登録されていません。</p>;
  const kindLabel = (k: string) => TROUBLE_KINDS.find((x) => x.id === k)?.label ?? k;
  return (
    <div className="max-h-[560px] overflow-auto">
      <table className="w-full border-collapse">
        <thead className="sticky top-0 bg-sheet">
          <tr className="border-b border-line">
            <th className={th}>No.</th>
            <th className={th}>施設</th>
            <th className={th}>年代</th>
            <th className={th}>介護度</th>
            <th className={th}>判定日</th>
            <th className={th}>判定1</th>
            <th className={th}>判定2</th>
            <th className={th}>施設の判断</th>
            <th className={th}>入居後のトラブル</th>
          </tr>
        </thead>
        <tbody>
          {data.cases.map((c) => (
            <tr key={c.no} className="border-b border-line/60 align-top">
              <td className={cx(td, "text-mute")}>{c.no}</td>
              <td className={cx(td, "max-w-44 truncate")}>{c.facility}</td>
              <td className={td}>{c.ageBand}</td>
              <td className={td}>{c.careLevel}</td>
              <td className={td}>{c.judgedOn ?? <span className="text-mute">未判定</span>}</td>
              <td className={td}>
                {c.grade ? (
                  <span className={cx("font-bold", GRADE_COLOR[c.grade])}>
                    {c.grade}
                    <span className="ml-1 text-[12px] font-normal text-mute">{c.riskScore}点</span>
                  </span>
                ) : (
                  "—"
                )}
              </td>
              <td className={td}>
                {c.signal ? (
                  <span className="inline-flex items-center gap-1">
                    <SignalDot s={c.signal} />
                    <span className="text-[12px] text-mute">{c.relationScore}点</span>
                  </span>
                ) : (
                  "—"
                )}
              </td>
              <td className={td}>{c.decision ? DECISION_LABELS[c.decision] : <span className="text-mute">未入力</span>}</td>
              <td className={cx(td, "whitespace-normal")}>
                {c.decision !== "accepted" ? (
                  <span className="text-mute">—</span>
                ) : c.trouble ? (
                  <>
                    <span className={cx(c.trouble === "major" && "font-bold text-alert")}>{TROUBLE_LABELS[c.trouble]}</span>
                    {c.troubleKinds.length > 0 && (
                      <span className="block text-[12px] text-ink-soft">{c.troubleKinds.map(kindLabel).join("・")}</span>
                    )}
                  </>
                ) : (
                  <span className="text-mute">未入力</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
