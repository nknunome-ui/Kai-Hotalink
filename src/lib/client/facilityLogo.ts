"use client";
import { useEffect, useState } from "react";
import { useAuth } from "./auth";

// 施設のロゴ（data URL）。画面ごとに何度も取りに行かないよう、取ったものを覚えておく。
let cache: { facilityId: string; logo: string | null } | null = null;
const listeners = new Set<(logo: string | null) => void>();

/** ロゴを変えたとき（受け入れ設定）に、開いている画面にも知らせる */
export function setCachedLogo(facilityId: string, logo: string | null) {
  cache = { facilityId, logo };
  listeners.forEach((fn) => fn(logo));
}

export function useFacilityLogo(): string | null {
  const { api, me } = useAuth();
  const fid = me?.facilityId ?? "";
  const [logo, setLogo] = useState<string | null>(cache && cache.facilityId === fid ? cache.logo : null);
  useEffect(() => {
    listeners.add(setLogo);
    return () => {
      listeners.delete(setLogo);
    };
  }, []);
  useEffect(() => {
    if (!fid || (cache && cache.facilityId === fid)) return;
    let alive = true;
    api<{ logo: string | null }>("/api/settings/logo")
      .then((r) => {
        cache = { facilityId: fid, logo: r.logo };
        if (alive) setLogo(r.logo);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, fid]);
  return logo;
}
