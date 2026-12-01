// 家族アンケートの設問定義。選択肢の値は内部コード、表示文はやわらかい表現にする。
// 内部の値・変数名も、家族が開示請求で見ても困らない言葉にしている。

import { MEDICAL_CARE } from "./medical";
import type { ResidentProfile } from "./types";

export interface SurveyOption {
  value: string;
  label: string;
}

export interface SurveyQuestion {
  id: string;
  text: string;
  type: "single" | "multi" | "text";
  options?: SurveyOption[];
  maxSelect?: number;
  /** この設問の答えが特定の値のとき、追加で自由記述を聞く */
  followUp?: { whenValue: string; id: string; text: string };
  /** 資料の内容に応じて追加された設問か */
  dynamic?: boolean;
  required?: boolean;
  /** text のとき、1行の短い入力にする（氏名・連絡先など） */
  short?: boolean;
  /** 設問の前に出す区切りの見出し（アンケート画面で使う） */
  section?: string;
  /** 選択肢の最後に「その他」を付け、選ぶと自由記述欄を出す（回答は `${id}_other` に入る） */
  other?: boolean;
  /** 自由記述の入力ヒント（例） */
  hint?: string;
  /** 任意だが、できるだけ書いてほしい設問 */
  recommended?: boolean;
}

/** 「その他」の自由記述の回答 ID */
export const otherId = (id: string) => `${id}_other`;
const OTHER: SurveyOption = { value: "other", label: "その他" };

// ---------- V2 アンケート（2026年12月〜）: 基本情報＋全20問 ----------
// 選択式は「5〜7択＋その他（自由記載）」、文章で答える設問が3問（問13・14・20）。
// 内部の値は、ご家族が開示請求で見ても困らない言葉にしている。

const opts = (list: [string, string][]): SurveyOption[] => [...list.map(([value, label]) => ({ value, label })), OTHER];

const V2_QUESTIONS: SurveyQuestion[] = [
  { id: "v_applicantName", section: "お申込みの方の基本情報", text: "お申込みの方のお名前", type: "text", short: true, required: true, hint: "例：山田 花子" },
  { id: "v_contact", text: "日中に連絡がつきやすい電話番号またはメールアドレス", type: "text", short: true, required: true },
  {
    id: "v_relation",
    section: "ご家族の関わり・意思決定について",
    text: "ご本人とのご関係を教えてください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["spouse", "配偶者"],
      ["childNear", "実子（ご本人と同居、または近くに住んでいる）"],
      ["childFar", "実子（ご本人と別居・遠方に住んでいる）"],
      ["childSpouse", "子の配偶者（義理のお子様）"],
      ["sibling", "兄弟姉妹"],
      ["relative", "孫・甥・姪などのご親族"],
    ]),
  },
  {
    id: "v_visitFrequency",
    text: "直近半年ほど、お申込みの方はご本人とどのくらいの頻度で直接会っていますか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["daily", "ほぼ毎日（同居、または毎日訪問している）"],
      ["twiceWeekly", "週に2〜3回程度"],
      ["weekly", "週に1回〜月に数回程度"],
      ["bimonthly", "2〜3か月に1回程度"],
      ["rarely", "半年に1回以下（遠方などでほとんど会えていない）"],
      ["restricted", "面会制限などで直接は会えていないが、病院・施設から状況を聞いている"],
    ]),
  },
  {
    id: "v_familyConsult",
    text: "ご入居の決定や今後の方針について、他のご家族・ご親族とはどのように相談されていますか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["alone", "他に相談する親族はいない（私ひとりで判断・決定できる）"],
      ["delegated", "親族間で話し合いができており、私に決定権が一任されている"],
      ["agreed", "親族と相談しながら進めており、おおむね意見は一致している"],
      ["divided", "関わる親族が複数おり、まだ意見が分かれている部分がある"],
      ["notTold", "普段関わっていない親族（遠方の兄弟など）に、まだ詳しくは話していない"],
      ["costPending", "費用の分担や今後の方針について、これから親族間で話し合う予定"],
    ]),
  },
  {
    id: "v_careLevel",
    section: "ご家族から見た「ご本人の今の状態」",
    text: "ご本人の今の要介護度はどれくらいですか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["support", "自立・要支援1〜2"],
      ["3", "要介護1"],
      ["4", "要介護2"],
      ["5", "要介護3"],
      ["6", "要介護4"],
      ["7", "要介護5"],
      ["unknown", "現在申請中・区分変更中、またはわからない"],
    ]),
  },
  {
    id: "v_mobility",
    text: "移動や歩行の様子について、ご家族から見た今の状態に近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["walk", "何も使わず一人で安定して歩ける（転倒の心配はほぼない）"],
      ["unsteady", "一人で歩けるが、ふらつきがあり転倒したことがある"],
      ["aid", "杖・歩行器・手すりがあれば移動できる"],
      ["escort", "移動にはスタッフの付き添い（見守り・手引き）が必要"],
      ["wheelchair", "主に車椅子で生活している（自分でこぐ、または介助）"],
      ["bed", "ベッドの上で過ごすことがほとんど（寝たきりに近い状態）"],
    ]),
  },
  {
    id: "v_eating",
    text: "お食事や飲み込み（嚥下）について、近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["normal", "普通のお食事を、一人で問題なく食べられる"],
      ["choke", "一人で食べられるが、むせやすいため見守りや声かけが必要"],
      ["texture", "一口大・きざみ・とろみなどの工夫（食形態の調整）が必要"],
      ["assist", "一部または全部について、スタッフの食事介助が必要"],
      ["appetite", "食欲にムラがあり、食べない時があるため促しや工夫が必要"],
      ["tube", "胃ろう・経鼻経管栄養・点滴など、口以外から栄養をとっている"],
    ]),
  },
  {
    id: "v_toilet",
    text: "排泄について、近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["independent", "日中・夜間ともに一人でトイレに行き、失敗もほとんどない"],
      ["partialAssist", "見守りやズボンの上げ下ろしなどの一部介助があればトイレでできる"],
      ["nightPads", "日中はトイレを使うが、夜間などはリハビリパンツ・パッドを使っている"],
      ["diaper", "常におむつを使っており、定期的な交換介助が必要"],
      ["confusion", "トイレの場所がわからない・おむつを外してしまうことがある"],
      ["catheter", "尿道カテーテル（バルーン）やストーマ（人工肛門など）を使っている"],
    ]),
  },
  {
    id: "v_cognition",
    text: "もの忘れや普段の意思疎通について、近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["clear", "もの忘れはほとんどなく、普段通りしっかり会話・判断ができる"],
      ["repeats", "同じことを聞くなどのもの忘れはあるが、日常会話は問題なくできる"],
      ["disoriented", "時間や場所がわからなくなる・つじつまが合わない会話が時々ある"],
      ["emotional", "感情の起伏が激しくなる・日常の動作の手順がわからなくなることがある"],
      ["hard", "会話がかみ合わないことが多く、生活全般で常に声かけが必要"],
      ["noComm", "言葉での意思疎通や、ご本人の意思確認が難しい状態である"],
    ]),
  },
  {
    id: "v_behaviors",
    text: "普段のご様子で、気になっている行動や症状があればすべて選んでください",
    type: "multi",
    required: true,
    other: true,
    options: opts([
      ["calm", "特に気になる行動はなく、普段は穏やかに過ごしている"],
      ["night", "夜間に目が覚めて起き出す・昼夜逆転や大声を出すことがある"],
      ["irritable", "不安やイライラから、強い口調になったり手が出たりすることがある"],
      ["refuse", "入浴・着替え・おむつ交換・服薬などを嫌がることがある"],
      ["goHome", "自宅に帰ろうとする・外へ歩き回ろうとすることがある"],
      ["stolen", "「財布や物を盗られた」「意地悪された」と訴えることがある"],
      ["dangerous", "点滴や管を抜いてしまう・異物を口にするなどの危険な行動がある"],
    ]),
  },
  {
    id: "v_caregiver",
    section: "これまでの介護の経緯・ご本人のお気持ち",
    text: "これまで、主にどなたが介護や身の回りのお世話をされてきましたか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["applicant", "お申込みの方ご自身が中心となって自宅で介護してきた"],
      ["family", "配偶者や他の同居家族が中心となって自宅で介護してきた"],
      ["services", "家族の介護は最小限で、ヘルパーやデイサービスなどを中心に利用していた"],
      ["alone", "一人暮らし（または高齢者世帯）で、ほぼご本人のみで生活していた"],
      ["facility", "他の有料老人ホーム・グループホーム・老健などの施設に入居していた"],
      ["hospital", "病院に入院しており、医療スタッフに任せていた"],
    ]),
  },
  {
    id: "v_reasons",
    text: "今回、施設へのご入居を検討された「きっかけ・理由」に近いものをすべて選んでください",
    type: "multi",
    required: true,
    other: true,
    options: opts([
      ["medical", "医療的ケアが必要になり、自宅や今の施設では対応が難しいため"],
      ["discharge", "入院先の病院から退院・転院を打診され、次の生活先が必要なため"],
      ["exhausted", "自宅での介護を続けてきたが、家族の体力・仕事面で限界を感じたため"],
      ["early", "今すぐ困ってはいないが、将来悪化する前に「早めの安心」として備えたいため"],
      ["dementia", "認知症の症状（徘徊・夜間の対応・火の不始末など）が進み、見守れないため"],
      ["dissatisfied", "現在（または以前）利用している施設・病院の対応や環境に不満・不安があるため"],
    ]),
  },
  {
    id: "v_selfConsent",
    text: "今回の施設入居について、ご本人はどのようにお感じになっていますか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["agreed", "ご本人も状況を理解し、入居することに納得・安心している"],
      ["somewhat", "最初は迷いがあったが、家族の説明でなんとなく受け入れている"],
      ["refusing", "自宅にいたい気持ちや不安が強く、まだ納得していない"],
      ["notTold", "反対される可能性があるため、まだ本人には伝えていない（入居までに話す予定）"],
      ["cannotConfirm", "認知症やご病気の状態により、ご本人の意向確認が難しい"],
    ]),
  },
  {
    id: "v_personality",
    text: "ご本人は普段どのようなご性格ですか？また、生活上のこだわりや「こう接すると喜ぶ／逆に嫌がる・怒る」といったポイントがあれば教えてください",
    type: "text",
    required: false,
    recommended: true,
    hint: "例：穏やかですが耳が遠いのでゆっくり話してほしい／プライドが高く子ども扱いされると怒る／清潔好きで毎日着替えたい",
  },
  {
    id: "v_pastServices",
    text: "これまで関わった病院・介護施設・ケアマネジャーなどの対応で、「助かった・良かった」と感じたことや、逆に「不満だった・もっとこうしてほしかった」と感じた出来事があれば教えてください",
    type: "text",
    required: false,
    recommended: true,
    hint: "例：前の病院はリハビリが丁寧で助かったが、家族への連絡が少なく不安だった（特になければ「特になし」とご記入ください）",
  },
  {
    id: "v_regularContact",
    section: "施設へのご希望・連絡・リスクへの考え方",
    text: "ご入居後、施設からの「定期的なご様子のご報告（定期連絡）」はどのくらいの頻度を希望されますか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["none", "定期的な連絡は不要（変化があった時だけでよい）"],
      ["monthly", "月に1回程度"],
      ["biweekly", "2週間に1回程度"],
      ["weekly", "週に1回程度"],
      ["twiceWeekly", "週に2回程度"],
      ["daily", "毎日、その日の様子を教えてほしい"],
    ]),
  },
  {
    id: "v_adhocContact",
    text: "体調の変化や出来事があった際の「随時のご連絡（随時連絡）」は、どの範囲まで希望されますか？",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["emergency", "救急搬送や入院が必要になりそうな「緊急・重大な変化」の時だけでよい"],
      ["special", "転倒・発熱・お薬の変更など「特別な変化があった場合」に連絡してほしい"],
      ["small", "小さなすり傷・あざ・軽いむせ・食事量の減少など「些細な変化」でも都度連絡してほしい"],
      ["diary", "毎日のバイタル（体温・血圧）や食事・排泄など、連絡帳のように細かく共有してほしい"],
      ["anytime", "夜間や早朝であっても、少しでも変化があれば時間帯を問わず即座に電話してほしい"],
    ]),
  },
  {
    id: "v_safetyBalance",
    text: "ご高齢者の生活では、配慮していても転倒や急な体調変化が起きることがあります。施設での「安全管理と生活のバランス」について、お考えに近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["freedom", "加齢や病気による転倒・変化は避けられないため、本人の自由や意思を優先してほしい"],
      ["balance", "見守りや環境整備で配慮しつつ、過度に行動を制限せず自然な生活を送らせてほしい"],
      ["safety", "本人の動きが多少制限されても、なるべく転倒やケガが起きないよう安全重視で対応してほしい"],
      ["prevention", "プロに預ける以上、転倒やすり傷などの事故が起きないよう徹底した見守りをお願いしたい"],
      ["investigate", "万が一転倒やトラブルが起きた際は、詳しい原因究明と再発防止策の報告を必ず求めたい"],
      ["consult", "まだイメージが湧かないため、施設でできる範囲や方針を聞いて相談したい"],
    ]),
  },
  {
    id: "v_familyRole",
    text: "ご入居後のご家族の関わり方（通院の付き添い・日用品の補充・面会など）について、ご希望に近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["active", "通院の付き添いや日用品の準備など、できることは積極的に家族で行いたい"],
      ["partial", "日用品の補充や面会は協力できるが、平日の急な通院などは施設とも相談したい"],
      ["paidSupport", "仕事や距離の都合があるため、有料サポートなども使いながら可能な範囲でお願いしたい"],
      ["facility", "家族での対応が難しいため、通院・買い物・洗濯など生活全般を施設側で完結してほしい"],
      ["delegateAll", "緊急時以外の手続きや判断も含め、入居後はできる限りすべて施設にお任せしたい"],
    ]),
  },
  {
    id: "v_endOfLife",
    text: "ご本人の最期のとき（看取り・急変時の医療）について、今のお考えに近いものを選んでください",
    type: "single",
    required: true,
    other: true,
    options: opts([
      ["naturalHere", "苦痛を和らげるケアを中心に、できる限り施設で穏やかに自然に見送りたい"],
      ["hereButHospital", "基本は施設での看取りを希望するが、苦しそうな時は病院での処置も相談したい"],
      ["transportNoProlong", "急変時は救急搬送を希望するが、過度な延命措置（人工呼吸器など）は望まない"],
      ["prolong", "1日でも長く生きられるよう、病院での積極的な治療・延命措置を希望する"],
      ["familySplit", "ご本人の意向がわからず、家族・親族の間でもまだ意見がまとまっていない"],
      ["undecided", "まだ実感が湧かず考えていないため、入居後に相談しながら決めていきたい"],
    ]),
  },
  {
    id: "v_concerns",
    text: "ご入居にあたり、今ご家族が一番心配されていること（ご本人の適応・費用面・他の方との関わりなど）や、施設に特に配慮・約束してほしいことがあればご記入ください",
    type: "text",
    required: false,
    hint: "どんな些細なことでも構いません。事前のご説明時に詳しくお答えいたします",
  },
];


// ---------- 現在のアンケート（2026年11月〜） ----------
// 面談時入力フォーム仕様の「1〜4」に対応する。ご家族の認識（Q1・Q2）は、資料の内容と比べて
// 入居前に説明すべき点（ギャップ）を見つけるのに使う。

const CURRENT_QUESTIONS: SurveyQuestion[] = [
  {
    id: "f_applicantName",
    section: "お申込みの方について",
    text: "お申込みの方のお名前",
    type: "text",
    short: true,
    required: true,
  },
  {
    id: "f_relation",
    text: "ご本人とのご関係",
    type: "single",
    required: true,
    options: [
      { value: "child", label: "子" },
      { value: "spouse", label: "配偶者" },
      { value: "childSpouse", label: "子の配偶者" },
      { value: "sibling", label: "兄弟姉妹" },
      { value: "grandchild", label: "孫" },
      { value: "other", label: "その他" },
    ],
  },
  {
    id: "f_contact",
    text: "日中に連絡がつきやすい電話番号またはメールアドレス",
    type: "text",
    short: true,
    required: true,
  },
  {
    id: "f_otherFamily",
    text: "ほかに、ご入居のことを一緒に考えているご家族はいらっしゃいますか？",
    type: "single",
    required: true,
    options: [
      { value: "none", label: "いない（私が中心に決める）" },
      { value: "involved", label: "いる（相談しながら決める）" },
      { value: "notInvolved", label: "いるが、あまり関わっていない" },
    ],
  },
  {
    id: "f_careLevel",
    section: "ご本人の今の状態について",
    text: "ご本人の今の要介護度はどれくらいですか？（おおよそで大丈夫です）",
    type: "single",
    required: true,
    options: [
      { value: "1", label: "要支援1" },
      { value: "2", label: "要支援2" },
      { value: "3", label: "要介護1" },
      { value: "4", label: "要介護2" },
      { value: "5", label: "要介護3" },
      { value: "6", label: "要介護4" },
      { value: "7", label: "要介護5" },
      { value: "applying", label: "申請中" },
      { value: "unknown", label: "わからない" },
    ],
  },
  {
    id: "f_mobility",
    text: "移動について、ご家族から見た今の様子に近いものを選んでください",
    type: "single",
    required: true,
    options: [
      { value: "walk", label: "一人で歩ける" },
      { value: "cane", label: "杖や歩行器があれば歩ける" },
      { value: "wheelchairSelf", label: "車椅子（自分で漕げる）" },
      { value: "wheelchairAssist", label: "車椅子（押してもらう必要がある）" },
      { value: "bedridden", label: "ほとんど寝たまま" },
    ],
  },
  {
    id: "f_eating",
    text: "食事について、近いものを選んでください",
    type: "single",
    required: true,
    options: [
      { value: "self", label: "自分で食べられる" },
      { value: "watch", label: "見守りが必要" },
      { value: "assist", label: "介助が必要" },
      { value: "tube", label: "胃ろうなど、口から以外の方法で栄養をとっている" },
    ],
  },
  {
    id: "f_toilet",
    text: "排泄について、近いものを選んでください",
    type: "single",
    required: true,
    options: [
      { value: "toilet", label: "トイレでできる" },
      { value: "pants", label: "リハビリパンツや尿取りパッドを使っている" },
      { value: "diaper", label: "おむつを使っている" },
      { value: "catheter", label: "バルーンなどの管を使っている" },
    ],
  },
  {
    id: "f_cognition",
    text: "もの忘れや会話について、近いものを選んでください",
    type: "single",
    required: true,
    options: [
      { value: "clear", label: "しっかりしている" },
      { value: "forgetful", label: "もの忘れがある" },
      { value: "sometimes", label: "時々つじつまが合わないことがある" },
      { value: "hard", label: "会話や意思の疎通が難しいことが多い" },
    ],
  },
  {
    id: "f_caregiver",
    section: "これまでの介護とお考えについて",
    text: "これまで、主にどなたが介護をされてきましたか？",
    type: "single",
    required: true,
    options: [
      { value: "self", label: "お申込みの方ご自身" },
      { value: "otherFamily", label: "ほかのご家族・親族" },
      { value: "hospital", label: "病院や前の施設" },
      { value: "homeService", label: "ヘルパーなどを利用して自宅で" },
    ],
  },
  {
    id: "f_reason",
    text: "今回、施設への入居を考えられた一番の理由を教えてください",
    type: "text",
    required: false,
  },
  {
    id: "f_endOfLife",
    text: "ご本人の最期のとき（看取り）について、今のお考えに近いものを選んでください",
    type: "single",
    required: true,
    options: [
      { value: "natural", label: "できる限り施設で、自然に見送りたい" },
      { value: "prolong", label: "病院での延命治療（胃ろうや人工呼吸器など）を希望する" },
      { value: "undecided", label: "まだ考えていない・わからない" },
    ],
  },
  {
    id: "f_reportFrequency",
    section: "施設へのご要望について",
    text: "施設からの「日々のご様子」のご報告は、どのくらいの頻度を希望されますか？",
    type: "single",
    required: true,
    options: [
      { value: "onChange", label: "何か変化があったときだけでよい（お任せする）" },
      { value: "monthly", label: "月に1回程度" },
      { value: "weekly", label: "毎週教えてほしい" },
      { value: "daily", label: "毎日の様子を細かく知りたい" },
    ],
  },
  {
    id: "f_priority",
    text: "施設での生活で、一番大切にしてほしいことは何ですか？",
    type: "single",
    required: true,
    options: [
      { value: "freedom", label: "本人の自由な生活・意思の尊重" },
      { value: "absoluteSafety", label: "転倒などの事故が「絶対に」起きないような安全管理" },
      { value: "medical", label: "医療体制の充実" },
    ],
  },
  {
    id: "f_requests",
    text: "そのほか、施設に特に配慮してほしいことや、ご要望があればご記入ください",
    type: "text",
    required: false,
  },
];

// ---------- 以前のアンケート（2026年10月まで） ----------
// すでに送った URL・回答済みのアンケートを表示・判定するために残している。

const BASE_QUESTIONS: SurveyQuestion[] = [
  {
    id: "q1_expectation",
    text: "施設に一番期待することは何ですか？（2つまで選べます）",
    type: "multi",
    maxSelect: 2,
    required: true,
    options: [
      { value: "safety", label: "安全・見守り" },
      { value: "medical", label: "医療的なケア" },
      { value: "enjoyment", label: "楽しく過ごせること" },
      { value: "familyRelief", label: "ご家族の負担が減ること" },
      { value: "wishes", label: "ご本人の希望をかなえること" },
    ],
  },
  {
    id: "q2_habits",
    text: "これまでの生活習慣（お酒、嗜好品、入浴の時間など）は、どの程度続けたいですか？",
    type: "single",
    required: true,
    options: [
      { value: "keep", label: "これまで通りできるだけ続けたい" },
      { value: "withinRules", label: "施設のルールの範囲で配慮してほしい" },
      { value: "followFacility", label: "安全を優先し、施設のやり方に合わせたい" },
    ],
    followUp: {
      whenValue: "keep",
      id: "q2_detail",
      text: "続けたい習慣を具体的に教えてください",
    },
  },
  {
    id: "q3_falls",
    text: "施設でも見守りに努めますが、加齢による筋力低下などで、転倒を完全に防ぐことは難しいのが現状です。この点について、どのようにお考えですか？",
    type: "single",
    required: true,
    options: [
      { value: "noInjury", label: "ケガは起きないようにしてほしい" },
      { value: "notify", label: "起きることはあると思うが、変化があれば連絡がほしい" },
      { value: "accept", label: "ある程度は仕方がないと理解している" },
    ],
  },
  {
    id: "q4_contact",
    text: "施設からのご連絡は、どんなときにあると安心ですか？（いくつでも選べます）",
    type: "multi",
    required: true,
    options: [
      { value: "incident", label: "ケガや体調の変化があったとき" },
      { value: "everyChange", label: "小さな変化でもその都度" },
      { value: "monthly", label: "月1回程度の定期報告" },
      { value: "other", label: "その他" },
    ],
  },
  {
    id: "q5_endOfLife",
    text: "今後、年齢やご病気の進行でお食事が進まなくなってきた場合、どのような対応を望まれますか？",
    type: "single",
    required: true,
    options: [
      { value: "allTreatment", label: "できる医療処置（胃ろうや点滴など）はしてほしい" },
      { value: "consult", label: "医師と相談しながら、その時に決めたい" },
      { value: "natural", label: "無理な延命はせず、自然に過ごすことを優先したい" },
      { value: "undecided", label: "まだ考えられていない" },
    ],
  },
];

const EMERGENCY_QUESTION: SurveyQuestion = {
  id: "q6_emergency",
  text: "急に容体が変わったとき、どのように対応してほしいですか？",
  type: "single",
  required: true,
  dynamic: true,
  options: [
    { value: "transport", label: "すぐに救急搬送してほしい" },
    { value: "contactFirst", label: "まず家族に連絡し、相談して決めたい" },
    { value: "doctor", label: "主治医の判断に任せたい" },
    { value: "discuss", label: "事前に話し合っておきたい" },
  ],
};

const TAIL_QUESTIONS: SurveyQuestion[] = [
  {
    id: "q7_differentCare",
    text: "施設の医師やスタッフから、ご家族のお考えと異なるケアの提案があった場合、どのように進めるのが安心ですか？",
    type: "single",
    required: true,
    options: [
      { value: "familyFirst", label: "ご家族の希望をできるだけ優先してほしい" },
      { value: "explain", label: "理由を十分に説明してもらってから決めたい" },
      { value: "collaborate", label: "専門職の意見を聞きながら、すり合わせて決めたい" },
    ],
  },
  {
    id: "q8_pastExperience",
    text: "これまで利用した病院や介護サービスで、困ったことや「もっとこうしてほしかった」と感じたことがあれば教えてください（任意）",
    type: "text",
    required: false,
  },
];

/** 医療的ケアがあると急変時の設問を追加する（設問の動的生成） */
export function needsEmergencyQuestion(profile: ResidentProfile | null): boolean {
  if (!profile) return false;
  // 呼吸・気道系か栄養・水分補給系のケアが必要な方は、急変時の対応を確認しておく
  return MEDICAL_CARE.some(
    (m) => (m.group === "respiratory" || m.group === "nutrition") && profile.medical[m.id] !== "none",
  );
}

/** これから発行するアンケートの設問。医療的ケアがあれば急変時の設問を足す */
export function buildSurvey(profile: ResidentProfile | null): SurveyQuestion[] {
  // V2 では急変時の医療を問19（看取り・急変時の医療）に含めたため、資料に応じた追加の設問はない
  void profile;
  return [...V2_QUESTIONS];
}

/** 2026年11月版のアンケート（f_ で始まる設問）。医療的ケアがあれば急変時の設問を足していた */
export function buildSurveyV1(profile: ResidentProfile | null): SurveyQuestion[] {
  const questions = [...CURRENT_QUESTIONS];
  if (needsEmergencyQuestion(profile)) {
    const at = questions.findIndex((q) => q.id === "f_endOfLife") + 1;
    questions.splice(at, 0, EMERGENCY_QUESTION);
  }
  return questions;
}

const ALL_QUESTIONS = [...V2_QUESTIONS, ...CURRENT_QUESTIONS, ...BASE_QUESTIONS, EMERGENCY_QUESTION, ...TAIL_QUESTIONS];

/** どの版の設問でも、回答の値を表示用の文字にする */
export function answerLabel(id: string, value: string): string {
  return labelOf(ALL_QUESTIONS, id, value);
}

/** 発行時に記録した設問IDから設問を復元する（以前のアンケートも、記録した順番どおりに） */
export function surveyByIds(ids: string[]): SurveyQuestion[] {
  return ids.map((id) => ALL_QUESTIONS.find((q) => q.id === id)).filter((q): q is SurveyQuestion => Boolean(q));
}

export type SurveyAnswers = Record<string, string | string[]>;

/** 回答の形式チェック。問題があればメッセージを返す。 */
export function validateAnswers(
  questions: SurveyQuestion[],
  answers: SurveyAnswers,
): string | null {
  for (const q of questions) {
    const a = answers[q.id];
    if (q.type === "text") {
      if (a !== undefined && (typeof a !== "string" || a.length > (q.short ? 200 : 2000))) {
        return `「${q.text}」の回答が長すぎます`;
      }
      if (q.required && (typeof a !== "string" || !a.trim())) return `未回答の設問があります：${q.text}`;
      continue;
    }
    const values = q.options!.map((o) => o.value);
    if (q.type === "single") {
      if (a === undefined || a === "") {
        if (q.required) return `未回答の設問があります：${q.text}`;
        continue;
      }
      if (typeof a !== "string" || !values.includes(a)) return "回答の形式が正しくありません";
    } else {
      const list = Array.isArray(a) ? a : [];
      if (q.required && list.length === 0) return `未回答の設問があります：${q.text}`;
      if (list.some((v) => !values.includes(v))) return "回答の形式が正しくありません";
      if (q.maxSelect && list.length > q.maxSelect) {
        return `「${q.text}」は${q.maxSelect}つまで選べます`;
      }
    }
    if (q.other) {
      const o = answers[otherId(q.id)];
      if (o !== undefined && (typeof o !== "string" || o.length > 1000)) return "自由記述が長すぎます";
      const chose = q.type === "single" ? a === "other" : Array.isArray(a) && a.includes("other");
      if (chose && (typeof o !== "string" || !o.trim())) return `「その他」の内容をご記入ください：${q.text}`;
    }
    if (q.followUp) {
      const f = answers[q.followUp.id];
      if (f !== undefined && (typeof f !== "string" || f.length > 1000)) {
        return "自由記述が長すぎます";
      }
    }
  }
  return null;
}

/** 回答を検証済みの形に絞り込む（未知のキーを捨てる） */
export function pickAnswers(questions: SurveyQuestion[], answers: SurveyAnswers): SurveyAnswers {
  const out: SurveyAnswers = {};
  for (const q of questions) {
    if (answers[q.id] !== undefined) out[q.id] = answers[q.id];
    if (q.other && answers[otherId(q.id)] !== undefined) out[otherId(q.id)] = answers[otherId(q.id)];
    if (q.followUp && answers[q.followUp.id] !== undefined) {
      out[q.followUp.id] = answers[q.followUp.id];
    }
  }
  return out;
}

export function labelOf(questions: SurveyQuestion[], id: string, value: string): string {
  const q = questions.find((x) => x.id === id);
  return q?.options?.find((o) => o.value === value)?.label ?? value;
}
