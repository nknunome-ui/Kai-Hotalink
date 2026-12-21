"use client";
import { useState } from "react";
import { Button, Notice, cx } from "@/components/ui";
import { useAuth } from "@/lib/client/auth";
import {
  DECISION_LABELS,
  TROUBLE_KINDS,
  TROUBLE_LABELS,
  type OutcomeDecision,
  type OutcomeTrouble,
  type TroubleKind,
} from "@/lib/domain/pilot";
import type { Resident } from "@/lib/domain/records";

const pill = (on: boolean) =>
  cx(
    "min-h-10 rounded-full border-2 px-4 text-[14px] font-bold transition-colors",
    on ? "border-brand-strong bg-brand-strong text-white" : "border-line bg-sheet text-ink-soft hover:border-brand-soft",
  );

/**
 * その後の結果（パイロット施設だけ）。HotaLink の判定が実際と合っていたかを確かめるために、
 * 受け入れたかどうかと、入居後のトラブルを記録してもらう。
 */
export function OutcomeCard({ resident, onChange }: { resident: Resident; onChange: () => void }) {
  const { api } = useAuth();
  const saved = resident.outcome ?? null;
  const [decision, setDecision] = useState<OutcomeDecision | null>(saved?.decision ?? null);
  const [trouble, setTrouble] = useState<OutcomeTrouble | null>(saved?.trouble ?? null);
  const [kinds, setKinds] = useState<TroubleKind[]>(saved?.troubleKinds ?? []);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "info" | "alert"; text: string } | null>(null);

  const dirty =
    decision !== (saved?.decision ?? null) ||
    trouble !== (saved?.trouble ?? null) ||
    [...kinds].sort().join() !== [...(saved?.troubleKinds ?? [])].sort().join();

  async function save() {
    if (!decision) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/residents/${resident.id}/outcome`, {
        method: "PUT",
        body: JSON.stringify({
          outcome: {
            decision,
            trouble: decision === "accepted" ? trouble : null,
            troubleKinds: decision === "accepted" && trouble && trouble !== "none" ? kinds : [],
          },
        }),
      });
      setMsg({ tone: "info", text: "保存しました" });
      onChange();
    } catch (e) {
      setMsg({ tone: "alert", text: e instanceof Error ? e.message : "保存できませんでした" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-6 rounded-3xl border-2 border-dashed border-brand-soft bg-sheet p-5 shadow-card sm:p-6">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-bold">その後の結果</h2>
        <span className="rounded-full bg-brand-tint px-2.5 py-0.5 text-[12px] font-bold text-brand-strong">実証導入</span>
      </div>
      <p className="mb-4 text-[13px] leading-relaxed text-ink-soft">
        HotaLink の判定が実際と合っていたかを確かめるため、決まったら入力してください。入居後のトラブルは、わかった時点で何度でも直せます。
        お名前は HotaLink の運営には伝わりません。
      </p>

      <p className="mb-2 text-[14px] font-bold">施設としての判断</p>
      <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="施設としての判断">
        {(Object.keys(DECISION_LABELS) as OutcomeDecision[]).map((d) => (
          <button key={d} type="button" role="radio" aria-checked={decision === d} className={pill(decision === d)} onClick={() => setDecision(d)}>
            {DECISION_LABELS[d]}
          </button>
        ))}
      </div>

      {decision === "accepted" && (
        <>
          <p className="mb-2 text-[14px] font-bold">入居後のトラブル</p>
          <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="入居後のトラブル">
            {(Object.keys(TROUBLE_LABELS) as OutcomeTrouble[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={trouble === t} className={pill(trouble === t)} onClick={() => setTrouble(t)}>
                {TROUBLE_LABELS[t]}
              </button>
            ))}
            {trouble === null && <span className="self-center text-[12px] text-mute">（入居してしばらくしてから入力）</span>}
          </div>
          {trouble && trouble !== "none" && (
            <div className="mb-4">
              <p className="mb-2 text-[14px] font-bold">
                どんなトラブルか<span className="ml-1 text-[12px] font-normal text-mute">（いくつでも）</span>
              </p>
              <div className="space-y-1.5">
                {TROUBLE_KINDS.map((k) => (
                  <label key={k.id} className="flex cursor-pointer items-center gap-2 text-[14px]">
                    <input
                      type="checkbox"
                      className="size-4 accent-brand-strong"
                      checked={kinds.includes(k.id)}
                      onChange={(e) => setKinds((ks) => (e.target.checked ? [...ks, k.id] : ks.filter((x) => x !== k.id)))}
                    />
                    {k.label}
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {msg && (
        <div className="mb-3">
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}
      <Button onClick={save} busy={busy} disabled={!decision || !dirty}>
        結果を保存
      </Button>
    </section>
  );
}
