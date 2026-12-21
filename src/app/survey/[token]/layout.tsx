import type { Metadata } from "next";

// ご家族向けのページ。HotaLink の名前は出さない（読み込み後、施設名に置き換える）
export const metadata: Metadata = {
  title: { absolute: "ご入居前のアンケート" },
  robots: { index: false, follow: false },
};

export default function SurveyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
