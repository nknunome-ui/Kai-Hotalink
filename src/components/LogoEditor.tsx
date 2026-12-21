"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useAuth } from "@/lib/client/auth";
import { setCachedLogo, useFacilityLogo } from "@/lib/client/facilityLogo";

const MAX_SIDE = 512;

/** 選んだ画像を一辺 512px までに縮めて data URL にする（透過を残すため PNG。大きければ WebP） */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("画像を読み込めませんでした"));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (png.length <= 300_000) return png;
    const webp = canvas.toDataURL("image/webp", 0.85);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 施設のロゴ（家族アンケートの画面・印刷用の案内・QRコードの真ん中に出す） */
export function LogoEditor({ editable }: { editable: boolean }) {
  const { api, me } = useAuth();
  const logo = useFacilityLogo();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/settings/logo", { method: "PUT", body: JSON.stringify({ logo: next }) });
      if (me) setCachedLogo(me.facilityId, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <p className="mb-1.5 text-[14px] font-bold">施設のロゴ</p>
      <p className="mb-2 text-[12.5px] text-ink-soft">
        ご家族向けのアンケート画面・印刷用の案内・QRコードの真ん中に表示されます。PNG・JPEG・WebP の画像を選んでください（正方形に近いものがきれいに出ます）。
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-20 place-items-center overflow-hidden rounded-2xl border border-brand-soft bg-white">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="施設のロゴ" className="max-h-full max-w-full object-contain p-1.5" />
          ) : (
            <span className="text-[12px] text-ink-soft">未設定</span>
          )}
        </div>
        {editable && (
          <div className="flex gap-2">
            <Button type="button" variant="quiet" disabled={busy} onClick={() => input.current?.click()}>
              {logo ? "画像を変える" : "画像を選ぶ"}
            </Button>
            {logo && (
              <Button type="button" variant="danger" disabled={busy} onClick={() => save(null)}>
                削除
              </Button>
            )}
          </div>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              await save(await shrink(file));
            } catch (err) {
              setError(err instanceof Error ? err.message : "画像を読み込めませんでした");
            }
          }}
        />
      </div>
      {busy && <p className="mt-2 text-[12.5px] text-ink-soft">保存しています…</p>}
      {error && <p className="mt-2 text-[12.5px] text-alert">{error}</p>}
      {editable && !busy && !error && <p className="mt-2 text-[12px] text-ink-soft">選ぶとすぐに保存されます。</p>}
    </div>
  );
}
