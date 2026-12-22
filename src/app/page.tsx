/* eslint-disable @next/next/no-img-element -- 紹介ページの画像は小さい静的ファイルなので、そのまま出す */
import type { Metadata } from "next";
import Link from "next/link";
import "./home.css";

// hotalink.jp のトップ: 施設の経営者・本部向けの紹介ページ。
// 施設の方は右上の「施設の方のログイン」から入る（未ログインなら /residents がログイン画面に案内する）。

export const metadata: Metadata = {
  title: { absolute: "HotaLink｜入居判定に、もうひとつの目を。" },
  description:
    "HotaLink は、有料老人ホームの入居判定を支援するサービスです。資料の読み取り、施設の基準での受け入れ判定、ご家族とのトラブル（カスハラ）の予測、入居判定会議のレポートまでを一つにまとめます。",
  robots: { index: true, follow: true },
};

export default function Home() {
  return (
    <div className="lp">
      <header className="top">
        <div className="wrap">
          <img src="/logo.png" alt="HotaLink" />
          <nav><a href="#problem">課題</a><a href="#features">できること</a><a href="#flow">使い方</a><a href="#effect">導入の効果</a></nav>
          <Link className="login" href="/residents">施設の方のログイン</Link>
          <a className="btn primary" href="#contact">お問い合わせ</a>
        </div>
      </header>

      <section className="hero">
        <div className="wrap">
          <div>
            <span className="eyebrow">有料老人ホームの入居判定支援サービス</span>
            <h1>入居判定に、<br /><em>もうひとつの目</em>を。</h1>
            <p className="sub">ご家族と施設が、すれ違わない入居を。</p>
            <p className="lead">HotaLink は、資料の読み取りから、施設の基準での受け入れ判定、ご家族とのトラブル（カスハラ）の予測、入居判定会議のレポートまでを一つにまとめます。職員を守り、どの施設でも同じ基準で判断できる体制をつくります。</p>
            <div className="ctas">
              <a className="btn primary" href="#contact">導入のご相談</a>
              <a className="btn ghost" href="#features">できることを見る</a>
            </div>
          </div>
          <div className="shots">
            <div className="shot"><img src="/lp/report.png" alt="入居判定レポートの画面（見本・架空のデータ）" /></div>
            <div className="judge"><img src="/lp/judge.png" alt="判定結果の画面（見本）" /></div>
          </div>
        </div>
      </section>

      <section className="pains" id="problem">
        <div className="wrap">
          <div className="sec-title">
            <div className="en">PROBLEM</div>
            <h2>入居の判断、こんな課題はありませんか</h2>
            <p>入居判定の「ばらつき」は、入居後のトラブルと職員の負担になって返ってきます。</p>
          </div>
          <div className="grid4">
            <div className="pain">
              <div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.4"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15 14.5c3 0 6 1.8 6 5"/></svg></div>
              <div className="q">判断が担当者の経験に<br />左右される</div>
              <p>同じ方でも、誰が面談したかで受け入れの判断が変わる。施設が増えるほど基準がそろわない。</p>
            </div>
            <div className="pain">
              <div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/></svg></div>
              <div className="q">入居後に、ご家族との<br />トラブルが起きる</div>
              <p>過度な要求や強い苦情（カスハラ）が続き、現場が疲弊する。職員の離職にもつながる。</p>
            </div>
            <div className="pain">
              <div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 5h11a3 3 0 013 3v11H7a3 3 0 01-3-3z"/><path d="M8 10h6M8 14h4"/></svg></div>
              <div className="q">「聞いていない」と<br />言われてしまう</div>
              <p>転倒や急変のリスク、施設でできること・できないことの説明が、ご家族に伝わりきっていない。</p>
            </div>
            <div className="pain">
              <div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg></div>
              <div className="q">資料の読み込みと<br />会議の準備に時間がかかる</div>
              <p>診療情報提供書や介護サマリーを読み、要点をまとめて会議資料を作るだけで手間がかかる。</p>
            </div>
          </div>
          <p className="bridge">HotaLink は、この判断を<b>見える形</b>にして、<b>施設の基準</b>でそろえます。</p>
        </div>
      </section>

      <section id="features">
        <div className="wrap">
          <div className="sec-title">
            <div className="en">FEATURES</div>
            <h2>HotaLink でできること</h2>
            <p>判定は施設が決めた基準とルールで行い、理由がすべて見えます。</p>
          </div>

          <div className="feature">
            <div className="text">
              <div className="num">01</div>
              <h3>資料を入れるだけで、<br />ご本人の状態を整理</h3>
              <p>診療情報提供書・介護サマリー・アセスメントなどを登録すると、AI が要介護度・医療的ケア・転倒歴・認知症の症状などを読み取ります。</p>
              <ul>
                <li>どの資料のどこに書いてあったか、根拠を一緒に表示</li>
                <li>読み取った内容は職員が確認・修正してから使う</li>
                <li>資料からはっきりしない点は「面談で確認すること」に</li>
              </ul>
            </div>
            <div className="panel">
              <p className="maru" style={{ margin: "0 0 10px", fontWeight: "700" }}>AI が読み取った状態（見本）</p>
              <div className="factors">
                <div><span>要介護度</span><span>要介護3 <span className="tag">根拠あり</span></span></div>
                <div><span>認知症の日常生活自立度</span><span>Ⅲa <span className="tag">根拠あり</span></span></div>
                <div><span>直近1年の転倒</span><span>3回（骨折あり）</span></div>
                <div><span>医療的ケア</span><span>なし</span></div>
                <div><span>認知・行動の症状</span><span>徘徊・離設、介護拒否</span></div>
              </div>
            </div>
          </div>

          <div className="feature rev">
            <div className="text">
              <div className="num">02</div>
              <h3>施設の受け入れ基準で、<br />A〜E の5段階で判定</h3>
              <p>看護体制、受け入れられる医療的ケアや症状、要介護度の範囲などを施設ごとに設定。その基準に照らして、決まったルールで判定します。</p>
              <ul>
                <li>判定の理由と、施設が取れる対応の提案を表示</li>
                <li>基準を変えたときの影響を、過去の方で試算できる</li>
                <li>複数の施設でも、同じ考え方で判断をそろえられる</li>
              </ul>
            </div>
            <div className="panel">
              <div className="grades">
                <div className="g" style={{ background: "#2f7d55" }}>A<small>受け入れ可</small></div>
                <div className="g" style={{ background: "#5e8c1f" }}>B<small>条件付き</small></div>
                <div className="g" style={{ background: "#b07d06" }}>C<small>要検討</small></div>
                <div className="g" style={{ background: "#c8452b" }}>D<small>困難</small></div>
                <div className="g" style={{ background: "#9b2f3f" }}>E<small>不可</small></div>
              </div>
              <div className="factors">
                <div><span><span className="tag">負担が大きい</span>身体介助・転倒の負担が大きい</span></div>
                <div><span><span className="tag">負担が大きい</span>認知・行動面の対応が必要</span></div>
                <div><span><span className="tag">条件</span>転倒リスクの説明・同意書での合意が前提</span></div>
              </div>
            </div>
          </div>

          <div className="feature">
            <div className="text">
              <div className="num">03</div>
              <h3>ご家族とのトラブル（カスハラ）を<br />入居前に予測</h3>
              <p>家族面談での様子と、ご家族に答えていただくアンケートから、入居後に関係がこじれやすいかを 0〜100 点で予測します。</p>
              <ul>
                <li>点数の理由を一つずつ表示（面談・アンケート・認識のずれ）</li>
                <li>ご家族の認識と実際の状態の「ずれ」を見える化</li>
                <li>アンケートは施設の名前・ロゴで、スマホから約30分</li>
              </ul>
            </div>
            <div className="panel">
              <p className="maru" style={{ margin: "0", fontWeight: "700" }}>カスハラ発生予測（見本）</p>
              <div className="meter"><i></i></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--mute)" }}><span>安全</span><span>注意</span><span>危険</span></div>
              <div className="factors" style={{ marginTop: "10px" }}>
                <div><span><span className="tag">面談</span>前の施設・病院への不満・トラブル</span><b>+25</b></div>
                <div><span><span className="tag">面談</span>事故ゼロや回復への過度な期待</span><b>+20</b></div>
                <div><span><span className="tag">アンケート</span>親族の意見がまだ分かれている</span><b>+10</b></div>
              </div>
            </div>
          </div>

          <div className="feature rev">
            <div className="text">
              <div className="num">04</div>
              <h3>入居判定会議のレポートと、<br />事前説明の準備まで</h3>
              <p>判定結果・問題点・面談で確認すること・ご家族に事前に伝えるべき点を、A4 横2枚のレポートにまとめます。会議でそのまま使えます。</p>
              <ul>
                <li>転倒リスクの同意書、急変時の方針の確認書などの文案</li>
                <li>入居前にやることのチェックリスト</li>
                <li>「言った・言わない」を防ぐ説明の記録に</li>
              </ul>
            </div>
            <div className="shot"><img src="/lp/report.png" alt="入居判定レポート（見本・架空のデータ）" /></div>
          </div>
        </div>
      </section>

      <section className="flow" id="flow">
        <div className="wrap">
          <div className="sec-title">
            <div className="en">FLOW</div>
            <h2>いつもの入居相談の流れのまま使えます</h2>
            <p>特別な機器は不要。パソコン・タブレットのブラウザで使えます。</p>
          </div>
          <div className="steps">
            <div className="step"><h4>資料の登録</h4><p>診療情報提供書・介護サマリーなどを登録</p></div>
            <div className="step"><h4>状態の確認</h4><p>AI が読み取った内容を職員が確認・修正</p></div>
            <div className="step"><h4>家族面談</h4><p>確認すべき点を見ながら面談し、様子を記録</p></div>
            <div className="step"><h4>家族アンケート</h4><p>QRコードからスマホで回答（約30分）</p></div>
            <div className="step"><h4>判定・レポート</h4><p>判定とカスハラ予測、会議用レポートを出力</p></div>
          </div>
        </div>
      </section>

      <section id="effect">
        <div className="wrap">
          <div className="sec-title">
            <div className="en">EFFECT</div>
            <h2>経営・本部にとっての導入効果</h2>
          </div>
          <div className="grid3">
            <div className="effect"><h3>職員を守る</h3><p>関係がこじれやすいご家族を入居前に把握し、説明や体制を整えてから受け入れられます。カスハラによる疲弊・離職の予防に。</p></div>
            <div className="effect"><h3>判断をそろえる</h3><p>施設ごとの受け入れ基準を設定し、同じルールで判定。担当者や施設による判断のばらつきを減らします。</p></div>
            <div className="effect"><h3>説明責任を果たす</h3><p>判定の理由・事前に説明すべき点・同意書の文案がそろうので、入居前の説明が確実になり、「聞いていない」を防ぎます。</p></div>
          </div>
        </div>
      </section>

      <section className="trust">
        <div className="wrap">
          <div className="sec-title">
            <div className="en">POLICY</div>
            <h2>安心して使っていただくために</h2>
          </div>
          <div className="grid3">
            <div className="item"><div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 12l2 2 4-4"/><path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/></svg></div><div><h4>判定はルールで決まる</h4><p>AI は資料の読み取りと抜き書きだけを行います。判定と点数は決まったルールで計算し、理由がすべて見えます。</p></div></div>
            <div className="item"><div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg></div><div><h4>データは施設ごとに分けて管理</h4><p>ほかの施設のデータは見えません。施設内でも、設定を変えられるのは管理者だけです。</p></div></div>
            <div className="item"><div className="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><path d="M16 11l2 2 4-4"/></svg></div><div><h4>最終判断は施設が行う</h4><p>HotaLink は判断を支える道具です。受け入れの最終判断は、これまでどおり施設が行います。</p></div></div>
          </div>
        </div>
      </section>

      <section className="contact" id="contact">
        <div className="wrap">
          <h2>導入のご相談・お問い合わせ</h2>
          <p>実際の画面を見ながらのご説明も承ります。お気軽にメールでご連絡ください。</p>
          <div className="boxes">
            <div className="box"><small>メールでのお問い合わせ</small><a href="mailto:kai@flavor-hotaru.jp">kai@flavor-hotaru.jp</a></div>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap">運営：HotaLink運営　© HotaLink</div>
      </footer>
    </div>
  );
}
