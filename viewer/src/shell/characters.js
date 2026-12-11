// The game's characters and looks, using the actual Live2D models from the story viewer.
// Each entry maps to a live2d model directory (viewer/public/live2d/<id>), with display names,
// signature quotes, greet lines, and tap reaction lines.

export const DEFAULT_CHARACTER = 'emilia01';

const DEFAULT_MOTIONS = ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'];

export const CHARACTERS = [
  // --- Emilia ---
  {
    id: 'emilia01', name: 'エミリア', outfit: '標準', initial: 'エ', color: 0x8a7cf8,
    quote: '待たせてごめんね、私はエミリア',
    greetLines: ['待たせてごめんね、私はエミリア', 'おかえりなさい！無事でよかった', '今日も一日、がんばろうね！', '私の名前はエミリア。ただのエミリアよ'],
    tapLines: ['ふふっ、くすぐったいよ', 'な、なに？急につんつんして…', 'もう、スバルったら…って、あれ？', 'すごーくびっくりした！', '私のこと、呼んでくれたの？', 'えへへ、なんだか照れちゃうな', 'パックなら、今はお昼寝中だよ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_doya', 'act_unazuku'],
  },
  {
    id: 'emilia_hood01', name: 'エミリア', outfit: 'フード', initial: 'エ', color: 0x8a7cf8,
    quote: 'ただのエミリアと呼んで',
    greetLines: ['私の名前はエミリア。家名はないの。ただのエミリアと呼んで', 'おかえりなさい！怪我はない？'],
    tapLines: ['フードをかぶってると、少し落ち着くの', 'ふふっ、つんつんしないで', 'すごーく嬉しいな'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'emilia_nemaki03', name: 'エミリア', outfit: '寝間着', initial: 'エ', color: 0x8a7cf8,
    quote: '今夜は月がすごーく綺麗ね',
    greetLines: ['今夜は月がすごーく綺麗ね', 'ふぁ…少し眠くなってきちゃった'],
    tapLines: ['もう、いたずらしないで', 'えへへ、おやすみの準備はできた？', '明日の朝も、一緒に起きようね'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'emilia_dress01', name: 'エミリア', outfit: 'ドレス', initial: 'エ', color: 0x8a7cf8,
    quote: '今日は特別な日なんだから',
    greetLines: ['今日は特別な日なんだから', 'このドレス、似合ってるかな…？'],
    tapLines: ['ふふっ、上手に踊れるかしら', '転ばないようにエスコートしてね', '特別な思い出になりそう！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'emilia_pink01', name: 'エミリア', outfit: '私服', initial: 'エ', color: 0x8a7cf8,
    quote: '『でーと』って、こんなに楽しいのね',
    greetLines: ['『でーと』って、こんなに楽しいものなのね', 'お待たせ！どこに行こうか？'],
    tapLines: ['手、繋いでもいいかな？', 'ふふっ、すごーくワクワクする！', '今日はたくさんお話ししようね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'emilia_mizugi01', name: 'エミリア', outfit: '水着', initial: 'エ', color: 0x8a7cf8,
    quote: '空も水面も青くて、すごーく綺麗！',
    greetLines: ['空も水面も青くて、すごーく綺麗！', '水遊び、一緒にしよ？'],
    tapLines: ['きゃっ、水しぶきが飛んできた！', 'ふふっ、水が冷たくて気持ちいい〜', '泳ぎ比べ、負けないんだから！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'emilia_bunny01', name: 'エミリア', outfit: 'バニー', initial: 'エ', color: 0x8a7cf8,
    quote: 'ウェルカムバニーへようこそ！',
    greetLines: ['ウェルカムバニーへようこそ！', 'こ、この耳…なんだか恥ずかしいな'],
    tapLines: ['ぴょんぴょん…って、これで合ってる？', 'もう、あんまり見つめないで〜', 'ふふっ、似合ってるならよかった！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'emilia_wedding01', name: 'エミリア', outfit: '花嫁', initial: 'エ', color: 0x8a7cf8,
    quote: 'お嫁さんになるのは女の子の夢なんだって',
    greetLines: ['お嫁さんになるのは女の子の夢なんだって', '生涯の誓い、大切にするね'],
    tapLines: ['ずっと、隣にいてくれる…？', 'ふふっ、幸せすぎて夢みたい', 'これからもよろしくね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'emilia_xmas01', name: 'エミリア', outfit: 'クリスマス', initial: 'エ', color: 0x8a7cf8,
    quote: 'めりーくりすます！',
    greetLines: ['めりーくりすます！', '聖夜のお祝いをしましょ！'],
    tapLines: ['プレゼント、喜んでくれるかな？', '雪が降ってきたね、綺麗…', 'あったかいスープ、作ってきたよ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'emilia_quest01', name: 'エミリア', outfit: '勇者', initial: 'エ', color: 0x8a7cf8,
    quote: '勇者として旅をしているの',
    greetLines: ['私の名前はエミリア。駆け出しだけど勇者として旅をしているの', '世界を救うために、出発しよ！'],
    tapLines: ['どんな困難だって、乗り越えてみせるわ！', '私の魔法、頼りにしてね！', '仲間と一緒なら、怖くないよ'],
    tapMotions: ['act_egao', 'act_doya', 'act_unazuku'],
  },
  {
    id: 'emilia_2022swimsuit01', name: 'エミリア', outfit: '水着2022', initial: 'エ', color: 0x8a7cf8,
    quote: '弾ける笑顔と水しぶき！',
    greetLines: ['弾ける笑顔と水しぶき！', '海辺の風が心地いいね'],
    tapLines: ['波打ち際で貝殻拾いしよ！', 'えへへ、太陽がまぶしいな', '夏はまだまだこれからだよ！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'emilia_kenkibanka01', name: 'エミリア', outfit: '剣鬼恋歌', initial: 'エ', color: 0x8a7cf8,
    quote: '向き合うべき過去',
    greetLines: ['この服、亜人戦争のときのものみたい。すごーく強そう', '過去の記憶をたどってみましょ'],
    tapLines: ['背筋がピンと伸びるわね', 'どんな過去も受け止めてみせるよ', 'ふふっ、頼もしいでしょ？'],
    tapMotions: ['act_egao', 'act_unazuku', 'act_doya'],
  },
  { id: 'emilia_2ndidle01', card: 10116001, name: 'エミリア', outfit: '軽やかな歌謡', initial: 'エ', color: 0x8a7cf8, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'emilia_spa01', card: 10117001, name: 'エミリア', outfit: '温泉名物の卓球', initial: 'エ', color: 0x8a7cf8, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'emilia_queen01', card: 10119001, name: 'エミリア', outfit: '氷雪に輝く王冠', initial: 'エ', color: 0x8a7cf8, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'emilia_magical01', card: 10121001, name: 'エミリア', outfit: '魔法少女シルバーリリィ', initial: 'エ', color: 0x8a7cf8, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Rem ---
  {
    id: 'rem01', name: 'レム', outfit: 'メイド服', initial: 'レ', color: 0x4fa8ff,
    quote: 'スバルくんのレムです',
    greetLines: ['スバルくんのレムです', 'メイザース辺境伯の使用人、レムと申します', 'お帰りをお待ちしておりました', '今日もレムが精一杯お仕えいたします'],
    tapLines: ['スバルくん、レムの頭を撫でてくれるのですか？', 'ふふっ、スバルくんなら何でも許してしまいます', 'レムはここにいますよ', 'スバルくん、大好きです', 'えへへ…もっと触ってください', 'ここから、始めましょう。一から…いいえ、ゼロから！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku'],
  },
  {
    id: 'rem_mizugi01', name: 'レム', outfit: '水着', initial: 'レ', color: 0x4fa8ff,
    quote: '波風に揺れる花',
    greetLines: ['海でもレムがスバルくんをお守りします！', '水着姿、似合っていますでしょうか…？'],
    tapLines: ['スバルくんの視線、嬉しいです', 'ふふっ、水遊びしましょう！', '日焼け止め、塗っていただけますか？'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'rem_wedding01', name: 'レム', outfit: '花嫁', initial: 'レ', color: 0x4fa8ff,
    quote: 'スバルくんのお嫁さん…',
    greetLines: ['スバルくんのお嫁さんになれるなんて…夢のようです', '永遠の誓いをお捧げします'],
    tapLines: ['スバルくん、ずっと愛しています', 'レムは世界一の幸せ者です', 'ふふっ、離さないでくださいね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'rem_dress01', name: 'レム', outfit: 'ドレス', initial: 'レ', color: 0x4fa8ff,
    quote: '華やかな装いです',
    greetLines: ['華やかな装いで、スバルくんをお出迎えします', '今日のエスコート、期待していますね'],
    tapLines: ['ドレス姿のレムも、好きですか？', 'ふふっ、手をお取りください', 'ずっと見つめていてほしいです'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'rem_nemaki01', name: 'レム', outfit: '寝間着', initial: 'レ', color: 0x4fa8ff,
    quote: 'おやすみなさい、スバルくん',
    greetLines: ['おやすみなさい、スバルくん', '良い夢が見られますように…'],
    tapLines: ['スバルくんの夢を見られたらいいな', 'ふふっ、少し眠くなってきました', '朝一番に起こしに参りますね'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'rem_xmas01', name: 'レム', outfit: 'クリスマス', initial: 'レ', color: 0x4fa8ff,
    quote: '聖夜をご一緒に',
    greetLines: ['メリークリスマス、スバルくん！', '聖夜をご一緒できて幸せです'],
    tapLines: ['スバルくんへのプレゼントを用意しました', '雪が綺麗ですね…', 'あったかいココアを淹れてきますね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'rem_winter01', name: 'レム', outfit: '防寒服', initial: 'レ', color: 0x4fa8ff,
    quote: '暖かくしてお出かけしましょう',
    greetLines: ['雪の日でも、レムはスバルくんのお側におります', '風邪を引かないよう、暖かくしてくださいね'],
    tapLines: ['スバルくんの手、温かいです…', 'ふふっ、マフラーお揃いですね', '雪だるま、一緒に作りましょう！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'rem_ogre01', name: 'レム', outfit: '鬼化', initial: 'レ', color: 0x4fa8ff,
    quote: 'スバルくんはレムが守ります',
    greetLines: ['スバルくんに危害を加える者は、レムが絶対に許しません！', '鬼の力を、スバルくんのために'],
    tapLines: ['レムの角…怖くありませんか？', 'スバルくんの前では、優しい鬼でいたいです', 'どんな敵でも薙ぎ払ってみせます！'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'rem_childhood01', name: 'レム', outfit: '幼少期', initial: 'レ', color: 0x4fa8ff,
    quote: '姉様と一緒なら…',
    greetLines: ['姉様のお手伝い、レムもがんばります！', 'あの…レムに何か用ですか？'],
    tapLines: ['姉様はレムの自慢なんです！', 'えへへ、頭撫でてくれるの…？', 'もっと役に立てるようにがんばる！'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'rem_valentine01', name: 'レム', outfit: 'バレンタイン', initial: 'レ', color: 0x4fa8ff,
    quote: 'レムの想いを込めて',
    greetLines: ['スバルくん！心を込めてチョコを作りました！', '受け取っていただけますか？'],
    tapLines: ['甘いですか？よかったです！', 'ふふっ、隠し味はレムの愛です', '来年も再来年も、渡させてくださいね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'rem_chocolatier01', name: 'レム', outfit: 'ショコラティエ', initial: 'レ', color: 0x4fa8ff,
    quote: '甘いチョコレートをどうぞ',
    greetLines: ['ショコラティエのレムです！美味しいお菓子をお届けします', 'スバルくんの好みに合わせて作りました'],
    tapLines: ['味見、お願いしてもいいですか？', 'エプロン姿、似合っていますか？', '甘いひとときをご一緒に'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'rem_magical01', name: 'レム', outfit: '魔法少女', initial: 'レ', color: 0x4fa8ff,
    quote: '魔法少女レムりんです！',
    greetLines: ['愛と正義の魔法少女、レムりんです！', 'スバルくんのために魔法をかけちゃいます！'],
    tapLines: ['えへへ、ポーズ決まってましたか？', 'ステッキを振るとハートが出るんですよ！', 'スバルくんの笑顔がレムの魔法です！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  { id: 'rem_kenkibanka01', card: 10411001, name: 'レム', outfit: '過去をなぎ払う鉄球', initial: 'レ', color: 0x4fa8ff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'rem_quest01', card: 10412001, name: 'レム', outfit: '楽にしてくれる僧侶', initial: 'レ', color: 0x4fa8ff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'rem_2ndidle01', card: 10416001, name: 'レム', outfit: '噴き上がる喝采', initial: 'レ', color: 0x4fa8ff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'rem_sports01', card: 10418001, name: 'レム', outfit: 'ひたむきなチアガール', initial: 'レ', color: 0x4fa8ff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'rem_amusementpark01', card: 10419001, name: 'レム', outfit: '至福の観覧車', initial: 'レ', color: 0x4fa8ff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Ram ---
  {
    id: 'ram01', name: 'ラム', outfit: 'メイド服', initial: 'ラ', color: 0xff6b8b,
    quote: 'ラムよ。用があれば何でも申し付けて頂戴',
    greetLines: ['ラムよ。用があれば何でも申し付けて頂戴', '帰ってきたのね、バルス', '今日もロズワール様のために精を出すわ'],
    tapLines: ['気安く触るんじゃないわよ、バルス', 'ラムの美貌に見惚れるのは許してあげるわ', 'まったく、手のかかる男ね', 'ふん、暇なら蒸かし芋でも作ったらどう？', 'ラムの視線が痛い？当然の報いよ'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'ram_childhood01', name: 'ラム', outfit: '幼少期', initial: 'ラ', color: 0xff6b8b,
    quote: '鬼の里の神童',
    greetLines: ['神童ラムよ。私に並び立つ者などいないわ', 'レムは私が守るの'],
    tapLines: ['気安く話しかけないで', '私の力、見せてあげてもいいわよ', 'レムに手を出したら承知しないわ'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_egao'],
  },
  {
    id: 'ram_nemaki01', name: 'ラム', outfit: '寝間着', initial: 'ラ', color: 0xff6b8b,
    quote: 'まどろみの朝よ',
    greetLines: ['まどろみの朝よ。静かにしなさい、バルス', 'まだ眠いのよ…'],
    tapLines: ['起こさないで頂戴', 'ふぁ…ロズワール様のお茶を淹れなきゃ', 'バルスには冷めたお茶で十分よ'],
    tapMotions: ['act_hohoemu', 'act_ikaru', 'act_doya'],
  },
  {
    id: 'ram_mizugi01', name: 'ラム', outfit: '水着', initial: 'ラ', color: 0xff6b8b,
    quote: '涼やかなお給仕よ',
    greetLines: ['涼やかなお給仕よ。ありがたく思いなさい', '海でもラムの美しさは変わらないわ'],
    tapLines: ['水しぶきをかけたら蹴り飛ばすわよ', '日陰で読書でもするわ', 'ロズワール様に見惚れていただくための水着よ'],
    tapMotions: ['act_doya', 'act_egao', 'act_ikaru'],
  },
  {
    id: 'ram_xmas01', name: 'ラム', outfit: 'クリスマス', initial: 'ラ', color: 0xff6b8b,
    quote: '聖夜のお給仕よ',
    greetLines: ['メリークリスマスよ。バルスにしては上出来ね', '聖夜のご馳走を作ってあげたわ'],
    tapLines: ['蒸かし芋ケーキよ。味わって食べなさい', 'ロズワール様へのプレゼントは何がいいかしら', 'ふん、感謝の言葉くらい言いなさい'],
    tapMotions: ['act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'ram_winter01', name: 'ラム', outfit: '防寒服', initial: 'ラ', color: 0xff6b8b,
    quote: '雪の日の外出よ',
    greetLines: ['寒い日は屋敷に籠もるに限るわ', '雪道で転ばないようにしなさい、バルス'],
    tapLines: ['手が冷たい？ラムの手を握るなんて百年早いわ', 'ロズワール様の暖炉を温めてくるわ', 'まったく、寒がりなんだから'],
    tapMotions: ['act_ikaru', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'ram_valentine01', name: 'ラム', outfit: 'バレンタイン', initial: 'ラ', color: 0xff6b8b,
    quote: '感謝して受け取りなさい',
    greetLines: ['感謝して受け取りなさい、バルス', 'ロズワール様の余り物だけどね'],
    tapLines: ['毒なんて入ってないわよ。…たぶんね', 'ふん、美味しいに決まってるでしょ', 'ラムの手作りチョコよ、平伏しなさい'],
    tapMotions: ['act_doya', 'act_egao', 'act_ikaru'],
  },
  {
    id: 'ram_quest01', name: 'ラム', outfit: '勇者', initial: 'ラ', color: 0xff6b8b,
    quote: '魔王討伐の旅よ',
    greetLines: ['魔王討伐の旅よ。ラムの足を引っ張らないでね', '賢者ラムの前に立ち塞がる敵はいないわ'],
    tapLines: ['私の魔法で一撃よ', 'バルスは荷物持ちでもやっていなさい', 'さっさと冒険を進めるわよ'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_egao'],
  },
  { id: 'ram_hood01', card: 11102001, name: 'ラム', outfit: '侵入者排除', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'ram_chocolatier01', card: 11109001, name: 'ラム', outfit: '姉様おすすめスイーツ', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'ram_2ndidle01', card: 11112001, name: 'ラム', outfit: '赤鬼ロックンロール', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'ram_sports01', card: 11113001, name: 'ラム', outfit: '強気なチアガール', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'ram_amusementpark01', card: 11114001, name: 'ラム', outfit: '絶叫コースター', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'ram_magical01', card: 11115001, name: 'ラム', outfit: '魔法少女レッドライム', initial: 'ラ', color: 0xff6b8b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Subaru ---
  {
    id: 'subaru01', name: 'スバル', outfit: 'ジャージ', initial: 'ス', color: 0xf59e0b,
    quote: '俺の名前はナツキ・スバル！',
    greetLines: ['俺の名前はナツキ・スバル！無知蒙昧にして天下無敵の文無し野郎だ！', 'よっ！待ってたぜ！', 'ビクトリー！今日も元気にいこうぜ！'],
    tapLines: ['わっ！いきなり何すんだよ！', 'へへっ、頼りにしてくれていいぜ？', '俺は諦めの悪さだけが取り柄だからな！', 'エミリアたんマジ天使！EMT！', 'つんつんすんなって！くすぐってぇ！', '何度だってやり直してやるさ！'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'subaru_butler01', name: 'スバル', outfit: '執事服', initial: 'ス', color: 0xf59e0b,
    quote: '使用人ナツキ・スバル、参上！',
    greetLines: ['ロズワール邸使用人、ナツキ・スバル！ビシッと決まってるだろ？', 'お帰りをお待ちしておりました、お嬢様！…なーんてな！'],
    tapLines: ['掃除洗濯、なんでも任せとけ！', '執事服って意外と動きやすいんだぜ', 'へへっ、似合ってるだろ？'],
    tapMotions: ['act_doya', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'subaru_gown01', name: 'スバル', outfit: 'ガウン', initial: 'ス', color: 0xf59e0b,
    quote: '優雅なガウン姿だぜ',
    greetLines: ['貴族気分を味わってみたぜ！どうだ？', '優雅な朝のひとときを満喫中だ'],
    tapLines: ['ふふん、セレブなオーラ出てるだろ？', 'コーヒーでも優雅に飲むとするか', 'ガウンを着こなす男、ナツキ・スバル！'],
    tapMotions: ['act_doya', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'subaru_winter01', name: 'スバル', outfit: '防寒服', initial: 'ス', color: 0xf59e0b,
    quote: 'チキチキ雪祭り！',
    greetLines: ['チキチキ雪祭りだぁぁ！雪合戦やろうぜ！', '防寒対策バッチリ！かまくらでも作るか！'],
    tapLines: ['雪玉くらえー！…あ、冷たっ！', 'エミリアたんの雪像を作るぜ！', '寒い時は体を動かすのが一番だな！'],
    tapMotions: ['act_egao', 'act_doya', 'act_bikkuri'],
  },
  {
    id: 'subaru_shirt01', name: 'スバル', outfit: '白シャツ', initial: 'ス', color: 0xf59e0b,
    quote: 'ラフな格好が一番落ち着くぜ',
    greetLines: ['よっ！今日もいい天気だな！', 'シャツ一枚が一番リラックスできるぜ'],
    tapLines: ['おっと、肩もみなら大歓迎だぜ！', 'へへっ、今日も張り切っていこうぜ', '何気ない日常が一番宝物だな'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'subaru_tshirt01', name: 'スバル', outfit: 'Tシャツ', initial: 'ス', color: 0xf59e0b,
    quote: '夏はやっぱりTシャツだな！',
    greetLines: ['夏だ！Tシャツだ！ナツキ・スバルだ！', '暑さに負けずにがんばろうぜ！'],
    tapLines: ['スイカ割りでもやるか！', 'アイス奢ってくれよ〜！', 'このTシャツ、元の世界のお気に入りなんだぜ'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'subaru_robe01', name: 'スバル', outfit: 'ローブ', initial: 'ス', color: 0xf59e0b,
    quote: '怪しいローブ姿のスバルだ！',
    greetLines: ['クックック…怪しい魔道士スバル参上！', 'このローブ、隠密行動にぴったりだろ？'],
    tapLines: ['正体を暴こうったってそうはいかないぜ！', '怪しくなんかないって！俺だ俺！', 'フードを深くかぶると雰囲気出るよな'],
    tapMotions: ['act_doya', 'act_bikkuri', 'act_egao'],
  },
  {
    id: 'subaru_after20y01', name: 'スバル', outfit: '20年後', initial: 'ス', color: 0xf59e0b,
    quote: '二十年越しの復讐鬼',
    greetLines: ['二十年越しの復讐鬼…俺の戦いは終わっちゃいない', '記憶の欠片を、拾い集めに来たのか？'],
    tapLines: ['甘っちょろいことは言ってられないんだよ', '失ったものは、もう二度と戻らない…', 'だが、進むしかないんだ'],
    tapMotions: ['act_ikaru', 'act_unazuku', 'act_tameiki'],
  },
  { id: 'subaru_quest01', card: 10307001, name: 'スバル', outfit: '制御不能の遊び心', initial: 'ス', color: 0xf59e0b, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Beatrice ---
  {
    id: 'beatrice01', name: 'ベアトリス', outfit: 'ドレス', initial: 'ベ', color: 0xf472b6,
    quote: '禁書庫を守るのがベティーの契約なのよ',
    greetLines: ['禁書庫に何の用かしら、人間', 'ふん、待っていたわけではないのよ', '気安くベティーの部屋に入ってくるんじゃないかしら'],
    tapLines: ['な、なれなれしく触るんじゃないのよ！', 'べ、ベティーはお前なんかに構っている暇はないかしら！', '頭を撫でるなんて…生意気なのよ', '…お前の隣にいてやってもいいかしら', 'ふん、もっと撫でても許してやらなくもないのよ'],
    tapMotions: ['act_gununu', 'act_ikaru', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'beatrice_mizugi01', name: 'ベアトリス', outfit: '水着', initial: 'ベ', color: 0xf472b6,
    quote: '水際の禁書庫かしら',
    greetLines: ['水際の禁書庫かしら。水に濡れるのは好まないのよ', '浮き輪があるから安心かしら'],
    tapLines: ['水鉄砲を向けるんじゃないのよ！', 'ふん、ベティーの水着姿に見惚れるかしら', '日傘を差して読書するのよ'],
    tapMotions: ['act_gununu', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'beatrice_halloween01', name: 'ベアトリス', outfit: 'ハロウィン', initial: 'ベ', color: 0xf472b6,
    quote: 'お菓子をくれないと悪戯するかしら',
    greetLines: ['トリック・オア・トリートかしら！お菓子をよこすのよ', 'ハロウィンの仮装も完璧なのよ'],
    tapLines: ['カボチャのお菓子を要求するかしら！', '悪戯されたくなかったら、頭を撫でるのよ', 'ふふん、ベティーはお化けより怖いのよ！'],
    tapMotions: ['act_egao', 'act_doya', 'act_gununu'],
  },
  {
    id: 'beatrice_xmas01', name: 'ベアトリス', outfit: 'クリスマス', initial: 'ベ', color: 0xf472b6,
    quote: '聖夜の装いなのよ',
    greetLines: ['メリークリスマスかしら。寒いのよ', 'ベティーにもプレゼントがあるのかしら…？'],
    tapLines: ['暖炉の前がベティーの特等席なのよ', 'ふん、プレゼントをもらってやらなくもないかしら', '聖夜を一緒に過ごしてあげるのよ'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_gununu'],
  },
  {
    id: 'beatrice_amusementpark01', name: 'ベアトリス', outfit: '遊園地', initial: 'ベ', color: 0xf472b6,
    quote: 'にぎやかな場所かしら',
    greetLines: ['にぎやかな場所かしら。迷子にならないように手を繋いであげるのよ', '観覧車に乗ってみたいかしら…'],
    tapLines: ['わ、ジェットコースターは苦手なのよ！', 'メリーゴーランドなら乗ってあげてもいいかしら', 'ふふん、楽しませてもらったのよ！'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'beatrice_quest01', name: 'ベアトリス', outfit: '勇者', initial: 'ベ', color: 0xf472b6,
    quote: '大魔法使いベティーなのよ',
    greetLines: ['大魔法使いベティーの魔力を見せつけてやるかしら！', 'ミーニャの一撃で魔王なんてイチコロなのよ'],
    tapLines: ['ベティーの陰魔法に恐れ慄くがいいかしら！', 'ふん、お前のことも守ってやるのよ', '頼りにしていいかしら！'],
    tapMotions: ['act_doya', 'act_egao', 'act_unazuku'],
  },
  { id: 'beatrice_after20y01', card: 11305001, name: 'ベアトリス', outfit: '取り残された者', initial: 'ベ', color: 0xf472b6, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'beatrice_2ndidle01', card: 11307001, name: 'ベアトリス', outfit: 'しゃぼん玉といっしょ', initial: 'ベ', color: 0xf472b6, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Felt ---
  {
    id: 'felt01', name: 'フェルト', outfit: '標準', initial: 'フ', color: 0xfacc15,
    quote: 'アタシの盗みの腕前は王都一だぜ！',
    greetLines: ['よっ！アタシに何か用か？', 'アタシの盗みの腕前は、王都じゃちょっとしたもんなんだぜ？', '退屈してたところだ、どっか行こうぜ！'],
    tapLines: ['わっ！いきなり触んなよな！', 'へへっ、足の速さなら誰にも負けねえぜ！', '爺っちゃに言いつけてやるからな！', 'アタシをからかうと痛い目見るぜ？'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_hohoemu', 'act_ikaru'],
  },
  {
    id: 'felt_dress01', name: 'フェルト', outfit: 'ドレス', initial: 'フ', color: 0xfacc15,
    quote: '窮屈な服だけどやってやるよ！',
    greetLines: ['王選だか何だか知らねえが、アタシが全部ぶっ壊してやるよ！', 'この服、動きづらくてかなわねえぜ'],
    tapLines: ['ドレス着ててもアタシはアタシだ！', 'ラインハルトの野郎、調子狂うぜ…', 'へっ、アタシに相応しい王座を奪ってやる！'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_doya'],
  },
  {
    id: 'felt_newyear01', name: 'フェルト', outfit: '迎春', initial: 'フ', color: 0xfacc15,
    quote: '新年のお祝いだぜ！',
    greetLines: ['あけましておめでとうだぜ！お年玉くれよな！', 'めでたい空気ってのも悪くねえな！'],
    tapLines: ['羽根つき勝負すっか！負けたら顔に墨だぜ！', '餅食いすぎて腹いっぱいだ〜', '今年も暴れ回ってやるぜ！'],
    tapMotions: ['act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'felt_beast01', name: 'フェルト', outfit: '獣耳', initial: 'フ', color: 0xfacc15,
    quote: 'がおー！似合ってるだろ？',
    greetLines: ['がおー！獣耳フェルト様だぜ！', '爪を研いでおいたからな、引っ掻くぞ！'],
    tapLines: ['耳触んなって！ピクピクしちまうだろ！', 'へへっ、身軽さ倍増だぜ！', '獲物は逃がさねえよ！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'felt_tigeryear01', name: 'フェルト', outfit: '虎耳メイド', initial: 'フ', color: 0xfacc15,
    quote: '虎耳メイドのお給仕だぜ！',
    greetLines: ['虎耳メイドのお給仕だ！…って柄じゃねえよ！', 'ラインハルトの差し金だな、まったく！'],
    tapLines: ['お茶淹れりゃいいんだろ、お茶！', '尻尾踏んだら許さねえからな！', 'へっ、こんな姿でも盗みは得意だぜ！'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'felt_2022swimsuit01', name: 'フェルト', outfit: '水着', initial: 'フ', color: 0xfacc15,
    quote: '浜辺で大はしゃぎだ！',
    greetLines: ['海だーっ！泳ぎ放題だな！', '砂浜ダッシュ勝負、負けねえぜ！'],
    tapLines: ['波に乗ってスイスイだ！', '水しぶきアタック！へへっ！', '夏は最高だな！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'felt_sports01', name: 'フェルト', outfit: '野球少女', initial: 'フ', color: 0xfacc15,
    quote: '俊足の野球少女参上！',
    greetLines: ['プレイボールだ！盗塁王フェルト様だぜ！', 'どんな打球も追いついてみせるよ！'],
    tapLines: ['ホームラン打ってやるぜ！', 'ベースランニングなら秒殺だ！', 'へへっ、ナイスキャッチ！'],
    tapMotions: ['act_doya', 'act_egao', 'act_unazuku'],
  },
  { id: 'felt_girl_festival01', card: 10207001, name: 'フェルト', outfit: '今日はお淑やかにお雛様', initial: 'フ', color: 0xfacc15, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Reinhard ---
  {
    id: 'reinhard01', name: 'ラインハルト', outfit: '近衛騎士', initial: 'ラ', color: 0xef4444,
    quote: '『剣聖』ラインハルト・ヴァン・アストレア',
    greetLines: ['『剣聖』の家系、ラインハルト・ヴァン・アストレア', '君の力になれるなら、喜んで', '今日が良い一日になるよう祈っているよ'],
    tapLines: ['僕に何か用かい？', '君の頼みなら、喜んで引き受けよう', 'ふふ、くすぐったいね', '何か困ったことがあれば、いつでも言ってくれ'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'reinhard_formal01', name: 'ラインハルト', outfit: '礼服', initial: 'ラ', color: 0xef4444,
    quote: '剣聖の名を冠して',
    greetLines: ['式典の礼服を身にまとっているよ', '騎士としての務めを果たそう'],
    tapLines: ['君をお守りするのが、僕の役目だ', 'ふふ、少し畏まりすぎたかな？', 'いつでも声をかけてくれ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  { id: 'reinhard_newyear01', card: 11203001, name: 'ラインハルト', outfit: '剣客・迎春', initial: 'ラ', color: 0xef4444, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'reinhard_tigeryear01', card: 11204001, name: 'ラインハルト', outfit: '赤髪の執事', initial: 'ラ', color: 0xef4444, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'reinhard_sports01', card: 11205001, name: 'ラインハルト', outfit: '野球でも最強', initial: 'ラ', color: 0xef4444, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'reinhard_idle01', card: 11206001, name: 'ラインハルト', outfit: '卯年を飾るスター', initial: 'ラ', color: 0xef4444, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Crusch ---
  {
    id: 'crusch01', name: 'クルシュ', outfit: '男装', initial: 'ク', color: 0x10b981,
    quote: '私に嘘は通用しない',
    greetLines: ['我が名はクルシュ・カルステン', '私に嘘は通用しない', 'よく戻った。今日の予定を確認しよう'],
    tapLines: ['急にどうした？何か報告でもあるのか？', '無礼者…とは言わんが、少々驚いたな', '私は私自身の信じる道を往くのみだ', 'ふっ、君といると退屈しないな'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_unazuku', 'act_shinken'],
  },
  {
    id: 'crusch_armor01', name: 'クルシュ', outfit: '甲冑', initial: 'ク', color: 0x10b981,
    quote: '戦陣に立つ騎士の姿だ',
    greetLines: ['我が剣は王国の正義のためにある', '戦陣に立つ覚悟はいつでもできている'],
    tapLines: ['百人一太刀の威力、見せてやろう', '武具の手入れは怠らない', '君の背中は私が守る'],
    tapMotions: ['act_shinken', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'crusch_dress01', name: 'クルシュ', outfit: 'ドレス', initial: 'ク', color: 0x10b981,
    quote: '華麗なる白蝶',
    greetLines: ['たまにはこうした装いも良いものだな', '夜会の席でも油断は禁物だ'],
    tapLines: ['ドレス姿に見惚れたか？ふっ、光栄だな', 'フェリスが張り切って選んでくれたのだ', '共に踊っていただけるか？'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'crusch_kimono01', name: 'クルシュ', outfit: '着物', initial: 'ク', color: 0x10b981,
    quote: '異国の装いも悪くない',
    greetLines: ['異国の着物というものだ。奥が深いな', '優雅さと動きやすさを兼ね備えている'],
    tapLines: ['帯の結び目が少々窮屈だがな', '凛とした心持ちになる', '君の目にはどう映っているだろうか'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'crusch_nemaki01', name: 'クルシュ', outfit: '寝間着', initial: 'ク', color: 0x10b981,
    quote: 'ひとときの休息を',
    greetLines: ['執務の手を止め、休息を取るとしよう', '夜の静寂は心を研ぎ澄ませてくれる'],
    tapLines: ['あまり無防備な姿は見せられんな…', 'ふふ、君も早く休むといい', '明日も良き日にしよう'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_tameiki'],
  },
  {
    id: 'crusch_2022swimsuit01', name: 'クルシュ', outfit: '水着', initial: 'ク', color: 0x10b981,
    quote: '海風を感じるのも心地よいな',
    greetLines: ['海風を感じるのも心地よいな', '鍛錬の一環として遠泳を試みようか'],
    tapLines: ['波の音に耳を傾けていると心が洗われる', 'フェリスがはしゃぎすぎて困るよ', '君も一緒に泳がないか？'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  { id: 'crusch_girl_festival01', card: 12207001, name: 'クルシュ', outfit: '左近の桜とお雛様', initial: 'ク', color: 0x10b981, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Ferris ---
  {
    id: 'ferris01', name: 'フェリス', outfit: '騎士服', initial: 'フ', color: 0x38bdf8,
    quote: 'フェリちゃんのお出迎えだよ〜ん！',
    greetLines: ['フェリちゃんのお出迎えだよ〜ん！', '今日も一日、クルシュ様のためにがんばるにゃ！', 'おかえり〜！フェリちゃん待ってたよ〜'],
    tapLines: ['にゃ〜ん！くすぐったいにゃ〜！', 'つんつんするなんて、えっちにゃんだから！', 'フェリちゃんの治癒魔法、受けてみる？', 'フェリちゃんはクルシュ様だけのものにゃんだからね！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'ferris_dress01', name: 'フェリス', outfit: 'ドレス', initial: 'フ', color: 0x38bdf8,
    quote: '小悪魔の本気を見せちゃうにゃ！',
    greetLines: ['小悪魔の本気を見せちゃうにゃ！', '可愛いフェリちゃんに見惚れちゃった？'],
    tapLines: ['ふふ〜ん、ドキドキした？', 'フェリちゃんの魅力にメロメロにゃ！', 'クルシュ様も褒めてくれたんだよ〜'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'ferris_kimono01', name: 'フェリス', outfit: '着物', initial: 'フ', color: 0x38bdf8,
    quote: '艶やかなフェリちゃんにゃ！',
    greetLines: ['着物姿のフェリちゃんも最高に可愛いでしょ？', 'おしとやかにお出迎えにゃん'],
    tapLines: ['袖をひらひら〜、どうかにゃ？', '帯がぎゅってなってて細身が際立つでしょ？', '甘えちゃってもいいかにゃ〜？'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  { id: 'ferris_after20y01', card: 11604001, name: 'フェリス', outfit: '忘却の治癒術師', initial: 'フ', color: 0x38bdf8, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Julius ---
  {
    id: 'julius01', name: 'ユリウス', outfit: '近衛騎士', initial: 'ユ', color: 0xa855f7,
    quote: '最優の騎士、ユリウス・ユークリウス',
    greetLines: ['近衛騎士団所属、ユリウス・ユークリウスだ', '我が友よ、無事の帰還を歓迎しよう', '騎士としての誇りにかけて、君を守ろう'],
    tapLines: ['失敬な、騎士に気安く触れるものではないよ', 'ふっ、君のそういう率直さは嫌いではないがね', '精霊たちも君に興味を示しているようだ', '最優の騎士として、君の期待に応えよう'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'julius_jersey01', name: 'ユリウス', outfit: 'ジャージ', initial: 'ユ', color: 0xa855f7,
    quote: '異世界の装いを借りてみたよ',
    greetLines: ['スバルから借りたジャージだ。意外と着心地が良いね', '騎士の鎧を脱ぎ、息抜きといこう'],
    tapLines: ['ふっ、私には似合わないかい？', '運動着としての機能性は実に見事だ', 'たまには肩肘を張らない時間も必要だね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'julius_mantleoff01', name: 'ユリウス', outfit: 'マントなし', initial: 'ユ', color: 0xa855f7,
    quote: '身軽な姿で任務に就く',
    greetLines: ['マントを外し、軽装で任務に当たるよ', '剣の冴えに曇りはない'],
    tapLines: ['素早い剣技には身軽さが重要だ', '我が六属性の精霊たちよ、力を貸してくれ', '君と共に歩めることを誇りに思うよ'],
    tapMotions: ['act_unazuku', 'act_egao', 'act_hohoemu'],
  },
  {
    id: 'julius_chocolatier01', name: 'ユリウス', outfit: 'ショコラティエ', initial: 'ユ', color: 0xa855f7,
    quote: '心づくしの品をお届けしよう',
    greetLines: ['ショコラティエのユリウスだ。甘美なひとときをお届けしよう', '心を込めて創り上げたチョコレートだよ'],
    tapLines: ['君の口に合えば嬉しいのだが', 'ふっ、甘い香りに包まれるのも悪くない', '一口どうぞ、我が友よ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  { id: 'julius_kimono01', card: 12002001, name: 'ユリウス', outfit: '花は桜木、人は騎士', initial: 'ユ', color: 0xa855f7, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Anastasia ---
  {
    id: 'anastasia01', name: 'アナスタシア', outfit: '私服', initial: 'ア', color: 0xc084fc,
    quote: '商会長の野心やで！',
    greetLines: ['ウチはアナスタシア・ホーシン。よろしゅうな', '儲け話の匂いがプンプンするなぁ！', 'おかえり！今日もがっぽり稼ごうな！'],
    tapLines: ['なになに？ウチに商談の持ち込みかいな？', 'タダでウチに触ろうなんて、いい度胸やなぁ', 'ウチは欲張りやから、欲しいもんは全部手に入れるで！', 'ふふっ、あんたと話すんは飽きひんなぁ'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'anastasia_dress01', name: 'アナスタシア', outfit: 'ドレス', initial: 'ア', color: 0xc084fc,
    quote: 'パーティには贈り物をな',
    greetLines: ['パーティには贈り物をな。商人の基本やで', 'このドレス、なかなかええ仕立てやろ？'],
    tapLines: ['社交界も戦場や。気合入れていかんとな', 'ウチのエスコート、頼りにしてるで？', 'ふふん、華やかさでも負けへんよ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'anastasia_kimono01', name: 'アナスタシア', outfit: '着物', initial: 'ア', color: 0xc084fc,
    quote: 'カララギ風の雅な装いや',
    greetLines: ['カララギ風の着物や。雅で風情があるやろ？', '商売繁盛の祈願にいこか！'],
    tapLines: ['袖の振りひとつで商談まとめたるわ', 'ふふっ、似合ってるやろ？', 'あんたとお茶でも飲みたい気分やね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'anastasia_chocolatier01', name: 'アナスタシア', outfit: 'ショコラティエ', initial: 'ア', color: 0xc084fc,
    quote: '甘い商談といこか！',
    greetLines: ['特製チョコレートの出来上がりや！', '甘い商談でみんなハッピーやな！'],
    tapLines: ['ひとくち食べたら虜になる味やで', '原価と利益率はバッチリ計算済みや！', 'あんたには特別におまけしたるわ'],
    tapMotions: ['act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'anastasia_2022swimsuit01', name: 'アナスタシア', outfit: '水着', initial: 'ア', color: 0xc084fc,
    quote: '海でも商機は見逃さへん！',
    greetLines: ['海でも商機は見逃さへんで！', 'パラソルと冷たいジュースはいらんか？'],
    tapLines: ['波の音聞きながらのんびりするんもええな', 'ふふっ、水着姿に見惚れたか？', '夏休みもがっぽり稼ぐで〜！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },

  // --- Priscilla ---
  {
    id: 'priscilla01', name: 'プリシラ', outfit: 'ドレス', initial: 'プ', color: 0xe11d48,
    quote: '妾の名はプリシラ・バーリエル',
    greetLines: ['妾の名はプリシラ・バーリエル。平伏すがよい', '妾を退屈させるでないぞ、凡愚め', 'この世界は妾にとって都合の良いようにできておる'],
    tapLines: ['無礼者が。妾に触れてよいと誰が許した？', 'ふん、妾の機嫌を損ねたいのか？', '妾を笑わせてみせよ、褒美を取らせてやる', '妾の美しさに眩暈でも起こしたか？'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'priscilla_dress01', name: 'プリシラ', outfit: '宴服', initial: 'プ', color: 0xe11d48,
    quote: '優雅なる饗宴を楽しもうぞ',
    greetLines: ['宴の始まりじゃ。美酒に酔いしれるがよい', '妾の輝きが全てを照らしておる'],
    tapLines: ['扇の陰から妾の視線を感じるか？', 'ふふっ、退屈しのぎにはなるのう', '妾の手を取る名誉を与えよう'],
    tapMotions: ['act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'priscilla_queen01', name: 'プリシラ', outfit: '王冠', initial: 'プ', color: 0xe11d48,
    quote: '妾が王となるは必然',
    greetLines: ['王冠など、妾の美しさの添え物にすぎん', 'ルグニカを妾の色に染め上げてやろう'],
    tapLines: ['妾の臣民よ、励むがよい', 'ふん、妾に傅くが幸福であるぞ', '覇道を進む妾を崇めるがよい'],
    tapMotions: ['act_doya', 'act_egao', 'act_ikaru'],
  },
  {
    id: 'priscilla_halloween01', name: 'プリシラ', outfit: 'ハロウィン', initial: 'プ', color: 0xe11d48,
    quote: '悪戯など興醒めよ',
    greetLines: ['夜の帳が下りたようじゃの', '魑魅魍魎など、妾の一瞥で灰燼に帰すわ'],
    tapLines: ['悪戯などしてみよ、首を刎ねてくれる', '菓子などより、妾に忠誠を誓え', 'ふふ、夜の月が妾を照らしておる'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_egao'],
  },
  {
    id: 'priscilla_2022swimsuit01', name: 'プリシラ', outfit: '水着', initial: 'プ', color: 0xe11d48,
    quote: '太陽の光を浴びる妾に見惚れよ',
    greetLines: ['太陽の神すら妾を賛美しておるわ', '海原も妾の庭園にすぎん'],
    tapLines: ['陽光が妾の肌を焦がすことなどあり得ん', 'ふっ、見惚れて言葉も出ぬか', '良き風が吹いておるのう'],
    tapMotions: ['act_doya', 'act_egao', 'act_hohoemu'],
  },
  { id: 'priscilla_nemaki01', card: 12702001, name: 'プリシラ', outfit: '夜半の誘惑', initial: 'プ', color: 0xe11d48, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'priscilla_xmas01', card: 12703001, name: 'プリシラ', outfit: '聖夜の装い', initial: 'プ', color: 0xe11d48, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Al ---
  {
    id: 'al01', name: 'アル', outfit: '標準', initial: 'ア', color: 0x64748b,
    quote: '隻腕の風来坊、アルだぜ',
    greetLines: ['よっ、兄弟！無事で何よりだぜ', 'オッサンに何か用かい？', '姫さんの機嫌を損ねねぇようにしねぇとな'],
    tapLines: ['おっと、オッサンをつついても何も出ねぇぜ？', 'まあ気楽にいこうや、兄弟', 'ヘルメット越しじゃ表情は見えねぇよな', 'ヤレヤレ、人使いが荒いねぇ'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_unazuku', 'act_nayamu'],
  },

  // --- Otto ---
  {
    id: 'otto01', name: 'オットー', outfit: '行商人', initial: 'オ', color: 0x94a3b8,
    quote: '旅商人オットー・スーウェンです！',
    greetLines: ['オットー・スーウェンと申します！', 'あ、おかえりなさい！無事でよかったです！', '今日も良い商売ができるといいですね！'],
    tapLines: ['わわっ！何ですか急に！', '僕、内政官兼なんでも屋じゃないんですけど！？', '言っておきますけど、僕にツケは効きませんよ！', 'またスバルさんに厄介事に巻き込まれそうな予感が…'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_kyouhu', 'act_nayamu'],
  },

  // --- Roswaal ---
  {
    id: 'roswaal01', name: 'ロズワール', outfit: '道化服', initial: 'ロ', color: 0x7c3aed,
    quote: '辺境伯ロズワール・L・メイザースだよ〜ぅ',
    greetLines: ['やぁ〜ぁやぁ〜ぁ、おかえりなさい〜い', 'メイザース辺境伯、ロズワール・L・メイザースだよ〜ぅ', 'き〜ぃみはどんな物語を紡ぐのか〜な？'],
    tapLines: ['おやお〜や、気安いことだね〜え', '私を試そうというのかな〜ぁ？', '全ては〜ぁ、私の福音書の示すがままに〜ぃ', 'くすぐったいこと〜ぉをするね〜え'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_unazuku', 'act_nayamu'],
  },
  {
    id: 'roswaal_formal01', name: 'ロズワール', outfit: '礼服', initial: 'ロ', color: 0x7c3aed,
    quote: 'たまには改まった格好もね〜ぇ',
    greetLines: ['式典用の礼装だよ〜ぅ。似合っているか〜な？', 'さあ、会談を始めようじゃあない〜か'],
    tapLines: ['ふふ〜ん、道化の化粧がないと新鮮か〜い？', '私の方針に揺らぎはないよ〜ぅ', '期待しているよ、我が友〜よ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  { id: 'roswaal_halloween01', card: 11503001, name: 'ロズワール', outfit: '月夜の吸血鬼', initial: 'ロ', color: 0x7c3aed, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'roswaal_quest01', card: 11504001, name: 'ロズワール', outfit: '魔王という宿業', initial: 'ロ', color: 0x7c3aed, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Pack ---
  {
    id: 'pack01', name: 'パック', outfit: '大精霊', initial: 'パ', color: 0x93c5fd,
    quote: 'ボクの名前はパック。大精霊さ',
    greetLines: ['ボクの名前はパック。リアの父親代わりさ', 'やぁ！今日もリアをよろしくね', 'ボクは朝から夕方までしか活動できないからね〜'],
    tapLines: ['ふふっ、ボクの毛並みは最高だろう？', 'リアを泣かせたら、容赦しないからね？', '肉球ぷにぷにするかい？', 'ん〜、そこそこ、気持ちいいかも'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_kangaeru'],
  },
  {
    id: 'pack_costume01', name: 'パック', outfit: '衣装', initial: 'パ', color: 0x93c5fd,
    quote: 'オシャレしてみたよ',
    greetLines: ['リアが選んでくれた衣装さ！可愛いだろう？', 'オシャレな大精霊の登場だよ！'],
    tapLines: ['蝶ネクタイが決まってるかい？', 'ふふっ、撫でてくれてもいいよ', 'リアの笑顔がボクの幸せさ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'pack_xmas01', name: 'パック', outfit: 'クリスマス', initial: 'パ', color: 0x93c5fd,
    quote: 'メリークリスマス！',
    greetLines: ['メリークリスマス！サンタパックだよ！', '良い子のみんなにプレゼントを届けよう'],
    tapLines: ['ソリを引くのはトナカイの役目だけどね', 'リアに素敵な贈り物をしなきゃ！', 'ほらほら、ケーキを食べようよ！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },

  // --- Petra ---
  {
    id: 'petra01', name: 'ペトラ', outfit: '村娘', initial: 'ペ', color: 0xfb7185,
    quote: '村一番の美少女ペトラです！',
    greetLines: ['スバル様、おかえりなさい！', '村一番の美少女ペトラです！', '今日も張り切ってお手伝いします！'],
    tapLines: ['えへへ、頭撫でてくれるんですか？', 'もう子供扱いしないでください〜！', 'スバル様のために、紅茶淹れてきますね！', 'ペトラ、もっともっと役に立ちたいです！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'petra_maid01', name: 'ペトラ', outfit: 'メイド服', initial: 'ペ', color: 0xfb7185,
    quote: '見習いメイド、がんばります！',
    greetLines: ['ロズワール邸見習いメイドのペトラです！', '先輩のレム様やラム様を見習って、お掃除がんばります！'],
    tapLines: ['お屋敷をピカピカにしてきました！', 'ふふっ、メイド服似合ってますか？', 'スバル様のお世話はペトラにお任せください！'],
    tapMotions: ['act_egao', 'act_doya', 'act_hohoemu'],
  },
  {
    id: 'petra_xmas01', name: 'ペトラ', outfit: 'クリスマス', initial: 'ペ', color: 0xfb7185,
    quote: 'サンタさんのお手伝いです！',
    greetLines: ['メリークリスマス、スバル様！', 'クリスマスの飾り付け、一緒にやりました！'],
    tapLines: ['プレゼント、喜んでもらえるといいな', 'えへへ、雪が降ってきましたね！', 'スバル様と過ごせて嬉しいです！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  { id: 'petra_valentine01', card: 13103001, name: 'ペトラ', outfit: 'ハッピーバレンタイン', initial: 'ペ', color: 0xfb7185, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Wilhelm ---
  {
    id: 'wilhelm01', name: 'ヴィルヘルム', outfit: '執事', initial: 'ヴ', color: 0x475569,
    quote: '老剣士の風格',
    greetLines: ['クルシュ様に仕える執事、ヴィルヘルム・ヴァン・アストレアと申します', '剣に生き、剣に生かされてきた老骨でございます', 'お帰りをお待ちしておりました'],
    tapLines: ['老骨に何かご用でしょうか', '妻テレシアの面影が、今も胸に…', '剣の道に終わりはございません', 'ふむ、鍛錬の成果が実を結ぶことを祈っております'],
    tapMotions: ['act_unazuku', 'act_egao', 'act_tameiki'],
  },
  {
    id: 'wilhelm_young01', name: 'ヴィルヘルム', outfit: '青年期', initial: 'ヴ', color: 0x475569,
    quote: '若き剣鬼、ただ一振りの剣となりて',
    greetLines: ['俺はヴィルヘルム。剣を振るうことしか知らねえ', '誰であろうと、俺の前を遮る奴は斬る'],
    tapLines: ['馴れ合うつもりはねえよ', '剣の腕を試したいなら相手になるぜ', '…テレシア、お前はなぜ花を見るんだ'],
    tapMotions: ['act_ikaru', 'act_shinken', 'act_unazuku'],
  },
  {
    id: 'wilhelm_weapon02', name: 'ヴィルヘルム', outfit: '抜刀', initial: 'ヴ', color: 0x475569,
    quote: '我が剣戟、受けてみよ',
    greetLines: ['この剣に懸けて、主をお守りいたします', '刃に迷いはございません'],
    tapLines: ['白鯨への一撃、魂に刻み込みました', '妻の仇を討つまで、私は倒れぬ', '研ぎ澄まされた刃の気迫をお感じくだされ'],
    tapMotions: ['act_shinken', 'act_unazuku', 'act_sakebu'],
  },
  { id: 'wilhelm_kenkibanka01', card: 12104001, name: 'ヴィルヘルム', outfit: '過去と対峙する剣鬼', initial: 'ヴ', color: 0x475569, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Theresia ---
  {
    id: 'theresia01', name: 'テレシア', outfit: '剣聖', initial: 'テ', color: 0xf43f5e,
    quote: '剣を厭う剣聖、テレシアよ',
    greetLines: ['私の名前はテレシア。『剣聖』テレシア・ヴァン・アストレアよ', '花を見るのが好きなの。貴方は花が好き？', '剣を振るうのは、大切な人を守るため…'],
    tapLines: ['ふふっ、優しい手ね', '花冠、一緒に作ってみる？', '私は、剣が好きじゃないの…でも、守りたい人がいるから', '貴方が無事でいてくれることが、私の願いよ'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_bikkuri', 'act_unazuku'],
  },
  {
    id: 'theresia_wedding01', name: 'テレシア', outfit: '白無垢', initial: 'テ', color: 0xf43f5e,
    quote: '白無垢の花嫁',
    greetLines: ['ヴィルヘルムに捧げる純白の花嫁衣裳よ', '生涯を共に歩む誓いを立てました'],
    tapLines: ['貴方に見守られて、幸せです', 'ふふっ、少し照れくさいわね', 'この幸せが、永遠に続きますように…'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_bikkuri'],
  },
  {
    id: 'theresia_armor01', name: 'テレシア', outfit: '甲冑', initial: 'テ', color: 0xf43f5e,
    quote: 'アストレアの剣にかけて',
    greetLines: ['王国を守るため、剣聖の務めを果たします', '剣を取らねばならない時が来たのね'],
    tapLines: ['龍剣レイドが、光を放っています', '私にできること、全てを尽くします', '恐れずに進みましょう'],
    tapMotions: ['act_shinken', 'act_egao', 'act_unazuku'],
  },
  { id: 'theresia_halloween', card: 12504001, name: 'テレシア', outfit: 'はじらう小悪魔', initial: 'テ', color: 0xf43f5e, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'theresia_xmas01', card: 12505001, name: 'テレシア', outfit: '気持ちを込めた贈り物', initial: 'テ', color: 0xf43f5e, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Ricardo, Mimi, Hetaro, Tibby ---
  {
    id: 'ricardo01', name: 'リカード', outfit: '傭兵', initial: 'リ', color: 0xb45309,
    quote: '『鉄の牙』隊長リカードや！',
    greetLines: ['ガッハッハ！『鉄の牙』隊長リカード様や！', 'お前さんのこと、守ったるから安心しとき！'],
    tapLines: ['痛快にいこうや！', 'おっ、肩でも揉んでくれるんか？', '嬢ちゃんの頼みなら命懸けで応えるで！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'],
  },
  {
    id: 'mimi01', name: 'ミミ', outfit: '傭兵', initial: 'ミ', color: 0xf97316,
    quote: 'ミミだよ〜！お腹空いた〜！',
    greetLines: ['ミミだよ〜！お腹空いた〜！何かちょーだい！', 'わーい！帰ってきた〜！遊ぼう遊ぼう！'],
    tapLines: ['えへへ〜！なでなでもっと〜！', 'ミミ、すっごく強いんだからね！がおー！', '美味しいもの食べに連れてって！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'mimi_after20y01', name: 'ミミ', outfit: '20年後', initial: 'ミ', color: 0xf97316,
    quote: '大人になったミミだよ！',
    greetLines: ['大人になったミミだよ！綺麗になったでしょ？', '相変わらず元気いっぱいにゃ！'],
    tapLines: ['ふふっ、頭撫でてくれるの？嬉しいな！', '昔と変わらず、みんなを守るよ！', '美味しいご飯、奢ってね！'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  {
    id: 'mimi_musha01', name: 'ミミ', outfit: '武者', initial: 'ミ', color: 0xf97316,
    quote: '武者姿のミミ、かっこいい？',
    greetLines: ['武者姿のミミだよ！いざ出陣にゃ！', '兜がちょっと重いけど負けないもん！'],
    tapLines: ['えいえいおー！勝利の雄叫びだ〜！', 'ミミの太刀筋、見切れるかにゃ？', 'へへっ、かっこいいでしょ！'],
    tapMotions: ['act_egao', 'act_doya', 'act_bikkuri'],
  },
  { id: 'mimi_halloween01', card: 11703001, name: 'ミミ', outfit: '腹ぺこ赤ずきん', initial: 'ミ', color: 0xf97316, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  {
    id: 'hetaro01', name: 'ヘータロー', outfit: '傭兵', initial: 'ヘ', color: 0xeab308,
    quote: 'お姉ちゃんを支えるヘータローです',
    greetLines: ['お姉ちゃんを支えるヘータローです！よろしくね！', 'ミミお姉ちゃんが迷惑かけてませんか…？'],
    tapLines: ['わわっ、くすぐったいです！', '僕も傭兵団の副隊長ですから、がんばります！', 'ティビーと力を合わせて陣頭指揮を執ります！'],
    tapMotions: ['act_bikkuri', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'hetaro_musha01', name: 'ヘータロー', outfit: '武者', initial: 'ヘ', color: 0xeab308,
    quote: '武者装束で引き締まります',
    greetLines: ['武者装束を身にまとうと、気が引き締まりますね', 'お姉ちゃんを守るために、いざ！'],
    tapLines: ['采配は僕にお任せください！', '甲冑が似合っていると言ってもらえて嬉しいです', 'みんなで無事に帰りましょう！'],
    tapMotions: ['act_egao', 'act_unazuku', 'act_hohoemu'],
  },
  {
    id: 'tibby01', name: 'ティビー', outfit: '傭兵', initial: 'ティ', color: 0x84cc16,
    quote: 'ティビーです。帳簿なら任せてください',
    greetLines: ['ティビーです。帳簿の計算ならお任せください', 'ミミ姉ちゃんたちの手綱を握るのが僕の仕事です'],
    tapLines: ['計算が狂うので突かないでください…', 'ふぅ、経費の計算が大変なんですよ', 'でも、家族のためならがんばれます'],
    tapMotions: ['act_bikkuri', 'act_unazuku', 'act_nayamu'],
  },

  // --- Shion ---
  {
    id: 'shion01', name: 'シオン', outfit: '夢幻術師', initial: 'シ', color: 0x22c55e,
    quote: '追憶郷の案内人、シオンだよ！',
    greetLines: ['シオンだよ！リゼロスのナビゲーターはお任せあれ！', 'おかえりなさい！追憶郷へようこそ！', '失われた記憶を取り戻しにいこう！'],
    tapLines: ['わわっ！急に突っつかないで〜！', 'えへへ、シオンのこと頼りにしてる？', '記憶の改変には気をつけてね！', 'シオンがばっちりサポートしちゃうよ！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_punpun', 'act_hohoemu'],
  },
  {
    id: 'shion_previous01', name: 'シオン', outfit: '過去', initial: 'シ', color: 0x22c55e,
    quote: '昔の私の姿だよ…',
    greetLines: ['昔の私の姿だよ…少し照れくさいな', '追憶郷が作られる前の記憶だよ'],
    tapLines: ['この頃の私、どんな風に見えるかな？', '大切な人たちを守りたかったんだ', '今のあなたに出会えて、本当によかった'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_kanashimu'],
  },
  { id: 'shion_spa01', card: 14103001, name: 'シオン', outfit: '紅葉舞う温泉', initial: 'シ', color: 0x22c55e, tapMotions: ['act_egao', 'act_unazuku'] },
  { id: 'shion_bunny01', card: 14104001, name: 'シオン', outfit: '跳ね回る給仕バニー', initial: 'シ', color: 0x22c55e, tapMotions: ['act_egao', 'act_unazuku'] },

  // --- Elsa ---
  {
    id: 'elsa01', name: 'エルザ', outfit: '外套', initial: 'エ', color: 0x881337,
    quote: '月下の暗殺者、エルザよ',
    greetLines: ['あら…私の名前はエルザ。エルザ・グランヒルテよ', 'いいわね…あなたの温もり、感じられるかしら', '今日も素敵な臓物が拝めるかしら…'],
    tapLines: ['ふふっ…そんなに私の腸を開いてほしいのかしら？', '急に触れるなんて、いけない人ね…', 'あなたのその綺麗なはらわた、見せてくれない？', 'くすぐったいわ…私のククリ刀が疼いてしまうわね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku'],
  },
  {
    id: 'elsa_nomantle01', name: 'エルザ', outfit: '外套なし', initial: 'エ', color: 0x881337,
    quote: '軽装の方が動きやすいわね',
    greetLines: ['身軽な格好の方が、獲物に近づきやすいの', 'ふふっ、私の素肌に見惚れているのかしら？'],
    tapLines: ['無防備に見えるかしら？試してみる？', 'あなたの温かい血潮、感じてみたいわ', 'ふふっ、ゾクゾクするわね'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku'],
  },
  {
    id: 'elsa_after20y01', name: 'エルザ', outfit: '20年後', initial: 'エ', color: 0x881337,
    quote: '時を経ても、私の渇きは消えないわ',
    greetLines: ['二十年の歳月など、私には関係ないわ', '今日も誰かの温もりが私を呼んでいるの'],
    tapLines: ['成熟した私の刃、味わってみる？', 'ふふっ…逃げられると思わないことね', '美しい臓物への愛は変わらないわ'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'elsa_wedding01', name: 'エルザ', outfit: '花嫁', initial: 'エ', color: 0x881337,
    quote: '純白の花嫁装束よ…素敵でしょう？',
    greetLines: ['純白のドレス…血の色で染めたら素敵かしら', '花嫁の私に、命を捧げてくれる？'],
    tapLines: ['永遠の誓い…あなたのはらわたと共に', 'ふふっ、愛を誓うナイフを受け取って', '美しい夜を始めましょう…'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri'],
  },
  { id: 'elsa_magician01', card: 10804001, name: 'エルザ', outfit: '妖艶なる奇術', initial: 'エ', color: 0x881337, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'elsa_xmas01', card: 10805001, name: 'エルザ', outfit: '真紅の贈り物', initial: 'エ', color: 0x881337, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },

  // --- Petelgeuse ---
  {
    id: 'petelgeuse01', name: 'ペテルギウス', outfit: '大罪司教', initial: 'ペ', color: 0x15803d,
    quote: '怠惰担当ペテルギウス・ロマネコンティ…デス！',
    greetLines: ['魔女教大罪司教『怠惰』担当、ペテルギウス・ロマネコンティ…デス！', 'アナタ、勤勉デスねぇ！実に、実に素晴らしい！', '我が脳が、震えるゥゥゥゥッ！'],
    tapLines: ['アナタ！愛に、愛に報いてイマスカッ！？', '怠惰デス！怠惰怠惰怠惰怠惰ァッ！', 'あぁ…見えざる手が、アナタを求めてイマス…！', 'アナタの勤勉さ、魔女の寵愛に値しマス！'],
    tapMotions: ['act_ikaru', 'act_bikkuri', 'act_sakebu', 'act_unazuku'],
  },

  // --- Echidna ---
  {
    id: 'echidna01', name: 'エキドナ', outfit: '強欲の魔女', initial: 'エ', color: 0xffffff,
    quote: 'ボクの名前はエキドナ。強欲の魔女さ',
    greetLines: ['ボクの名前はエキドナ。『強欲の魔女』と名乗った方が通りが良いかな？', 'やあ、ボクのお茶会へようこそ', 'ボクは知識を愛している。キミのことも、もっと知りたいな'],
    tapLines: ['ふふっ、ボクに触れるなんて、知的好奇心が旺盛だね', 'ボクの体液で淹れたお茶でも飲むかい？', 'キミという存在は、ボクの知識欲を大いに刺激してくれるよ', '照れくさいな…ボクは人付き合いが得意じゃないんだ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_kangaeru'],
  },
  {
    id: 'echidna_xmas01', name: 'エキドナ', outfit: 'クリスマス', initial: 'エ', color: 0xffffff,
    quote: '聖夜のお茶会も悪くないね',
    greetLines: ['聖夜のお茶会へようこそ。特別な知識をお裾分けしよう', 'ボクへのプレゼントかい？知的好奇心がそそられるね'],
    tapLines: ['雪景色を見ながらの対話も風情があるよ', 'ふふっ、ボクと過ごす聖夜は退屈させないさ', 'もっとボクにいろんなことを教えておくれよ'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  {
    id: 'echidna_valentine01', name: 'エキドナ', outfit: 'バレンタイン', initial: 'エ', color: 0xffffff,
    quote: 'ボクの知識を込めた贈り物さ',
    greetLines: ['バレンタインという儀礼について、ボクなりの解釈を形にしてみたよ', 'キミへの特別な贈り物さ。受け取ってくれるかい？'],
    tapLines: ['成分を分析してみるかい？愛情も含まれているはずだよ', 'ふふっ、キミの反応を観察するのは実に興味深い', '甘いひとときを堪能しようじゃないか'],
    tapMotions: ['act_egao', 'act_hohoemu', 'act_doya'],
  },
  { id: 'echidna_summer01', card: 18404001, name: 'エキドナ', outfit: '眩しい夏のひととき', initial: 'エ', color: 0xffffff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'echidna_magical01', card: 18406001, name: 'エキドナ', outfit: '魔法少女ホワイトグロキシニア', initial: 'エ', color: 0xffffff, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Garfiel & Frederica ---
  {
    id: 'garfiel01', name: 'ガーフィール', outfit: '『聖域』の盾', initial: 'ガ', color: 0xd97706,
    quote: '『聖域』の盾、ガーフィール様だ！',
    greetLines: ['『聖域』の盾、ガーフィール・ティンゼル様だ！', '最強の俺様が来たからには百人力だぜ！'],
    tapLines: ['つんつんすんなって！牙で噛み砕くぞ！', 'へっ、鍛え方が違うんだよ！', 'ラムの姐さんのためなら何だってやってやるぜ！'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_egao', 'act_sakebu'],
  },
  { id: 'garfiel_tigeryear01', card: 15702001, name: 'ガーフィール', outfit: '執事兼用心棒', initial: 'ガ', color: 0xd97706, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  {
    id: 'frederica01', name: 'フレデリカ', outfit: 'メイド', initial: 'フ', color: 0xd97706,
    quote: 'ロズワール邸のメイド長、フレデリカです',
    greetLines: ['ロズワール邸のメイド長を務めております、フレデリカ・バウマンです', 'お帰りをお待ちしておりました'],
    tapLines: ['牙を隠す礼儀は心得ております', 'ふふっ、お屋敷の規律はお任せください', '弟のガーフィールがお騒がせしていませんか？'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_unazuku'],
  },
  { id: 'frederica_tigeryear01', card: 15102001, name: 'フレデリカ', outfit: '和装のメイド長', initial: 'フ', color: 0xd97706, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },

  // --- Witches ---
  {
    id: 'typhon01', name: 'テュフォン', outfit: '傲慢の魔女', initial: 'テ', color: 0x06b6d4,
    quote: 'キリキリ罪を白状するのだ！',
    greetLines: ['ボクはテュフォン！『傲慢の魔女』なのだ！', 'お前は悪人か？善人か？キリキリ白状するのだ！'],
    tapLines: ['ぎゅーって握手するのだ！痛くないなら悪人じゃないのだ！', 'ふふん、ボクに悪戯したら裁きを下すのだ！', 'お腹撫でてくれるのか？えへへ〜！'],
    tapMotions: ['act_egao', 'act_bikkuri', 'act_doya'],
  },
  {
    id: 'minerva01', name: 'ミネルヴァ', outfit: '憤怒の魔女', initial: 'ミ', color: 0xf43f5e,
    quote: '傷つく者を見過ごすわけにはいかないわ！',
    greetLines: ['私はミネルヴァ！『憤怒の魔女』よ！', '誰かが泣いてるの見過ごせるわけないでしょ！'],
    tapLines: ['殴って治す！これが私のやり方よ！', 'あんた、怪我はない！？大丈夫！？', '理不尽な悲しみなんて、私が全部ぶっ飛ばしてやるわ！'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_bikkuri'],
  },
  { id: 'minerva_xmas01', card: 19302001, name: 'ミネルヴァ', outfit: '笑顔を願う贈り物', initial: 'ミ', color: 0xf43f5e, tapMotions: ['act_bikkuri', 'act_unazuku'] },
  {
    id: 'daphne01', name: 'ダフネ', outfit: '暴食の魔女', initial: 'ダ', color: 0x78716c,
    quote: 'お腹が空いたのです…',
    greetLines: ['ダフネなのです…『暴食の魔女』なのです…', 'お腹が空いて、死にそうなのです…'],
    tapLines: ['食べてもいいのですか…？がぶっ！', '百足棺桶の中でじっとしているのです…', 'いっぱい美味しいものが食べたいのです…'],
    tapMotions: ['act_nayamu', 'act_bikkuri', 'act_hohoemu'],
  },
  {
    id: 'carmilla01', name: 'カーミラ', outfit: '色欲の魔女', initial: 'カ', color: 0xf472b6,
    quote: 'あ、あの…見ないでください…',
    greetLines: ['あ、あの…カーミラです…『色欲の魔女』です…', 'ひ、人前に出るのは苦手なのです…'],
    tapLines: ['ひゃっ！さ、触らないでください〜！', 'わ、私を見つめると息ができなくなっちゃいますよ…？', '愛されたいだけなのです…'],
    tapMotions: ['act_bikkuri', 'act_kanashimu', 'act_hohoemu'],
  },
  {
    id: 'sekhmet01', name: 'セクメト', outfit: '怠惰の魔女', initial: 'セ', color: 0x64748b,
    quote: 'ふぅ…息をするのも面倒だねえ…',
    greetLines: ['はぁ…セクメトだよ…『怠惰の魔女』さね…', '立っているのも億劫だよ…ふぅ…'],
    tapLines: ['つんつんする力すら惜しいねえ…', '寝転がらせておくれよ…はぁ…', '面倒なことは全部後回しさね…'],
    tapMotions: ['act_tameiki', 'act_nayamu', 'act_unazuku'],
  },

  // --- Story characters ---
  {
    id: 'rom01', name: 'ロム爺', outfit: '巨人族', initial: 'ロ', color: 0x71717a,
    quote: '盗品蔵のロム爺だ。何か売りに来たか？',
    greetLines: ['盗品蔵のロム爺だ。何か売りに来たか？', 'フェルトの奴がいつも世話になってるな'],
    tapLines: ['巨人族の怪力、甘く見るなよ', '酒でも一杯引っ掛けていくか？', 'フェルトを泣かせたらタダじゃ置かんぞ'],
    tapMotions: ['act_unazuku', 'act_egao', 'act_tameiki'],
  },
  {
    id: 'kadomon01', name: 'カドモン', outfit: '果物屋', initial: 'カ', color: 0xef4444,
    quote: 'リンガ買ってかねえならあっち行きな！',
    greetLines: ['へいらっしゃい！新鮮なリンガだよ！', '冷やかしならお断りだぜ！'],
    tapLines: ['リンガ買ってかねえならあっち行きな！', '美味いリンガを食って元気出しな！', '家族のために今日も商売繁盛だ！'],
    tapMotions: ['act_ikaru', 'act_egao', 'act_unazuku'],
  },
  {
    id: 'ton01', name: 'ガストン', outfit: 'トン', initial: 'ト', color: 0x3b82f6,
    quote: 'オレたちゃ三人組のトン様だ！',
    greetLines: ['オレたちゃ三人組のトン様だ！', '気は優しくて力持ち、それがオレよ！'],
    tapLines: ['カンとチンと一緒に王都を仕切ってんだ！', '痛い目に遭いたくなかったら小遣い寄越しな！', '…って、本当は乱暴なことしたくねえんだよな'],
    tapMotions: ['act_doya', 'act_bikkuri', 'act_nayamu'],
  },
  {
    id: 'kan01', name: 'カンバリー', outfit: 'カン', initial: 'カ', color: 0x10b981,
    quote: 'カン様を舐めんじゃねえぞ！',
    greetLines: ['小柄だからって舐めんなよ！カン様だ！', '子分募集中だ！お前も入るか？'],
    tapLines: ['すばしっこさならトンより上だぜ！', 'へっ、度胸だけは誰にも負けねえよ！', '三人揃えば怖いもんなしよ！'],
    tapMotions: ['act_ikaru', 'act_doya', 'act_egao'],
  },
  {
    id: 'chin01', name: 'ラチンス', outfit: 'チン', initial: 'チ', color: 0x8b5cf6,
    quote: 'ヘッ、いいカモが見つかったぜ！',
    greetLines: ['危うい刃のチン様のお出ましだ！', 'ヘッ、いい獲物を見つけたぜ！'],
    tapLines: ['ナイフの腕前、見せてやろうか？', 'トンとカンの兄貴たちについていくぜ！', '路地裏で待ち伏せすんのが得意なんだよ！'],
    tapMotions: ['act_doya', 'act_ikaru', 'act_bikkuri'],
  },
  {
    id: 'bordeaux01', name: 'ボルドー', outfit: '文官', initial: 'ボ', color: 0x6b7280,
    quote: '賢人会のボルドー・ゼルゲフである',
    greetLines: ['ルグニカ賢人会のボルドー・ゼルゲフである', '王選の行方を厳正に見守るのが我らの務め'],
    tapLines: ['無礼者！身の程を弁えよ！', '国の秩序を乱すことは断じて許さん！', '竜の盟約に基づき、正しき王を迎えねばならんのだ'],
    tapMotions: ['act_ikaru', 'act_unazuku', 'act_tameiki'],
  },
  {
    id: 'tarco01', name: 'タルコ', outfit: '犬鬼', initial: 'タ', color: 0xd97706,
    quote: '過去に足掻く犬鬼',
    greetLines: ['過去に足掻く犬鬼、タルコだ', '己の信念を曲げるつもりはない'],
    tapLines: ['俺の牙はまだ折れちゃいねえ', '守るべきもののために戦うのみだ', 'ふん、同情なら間に合ってるぜ'],
    tapMotions: ['act_ikaru', 'act_unazuku', 'act_shinken'],
  },
  {
    id: 'zelga01', name: 'ゼルガ', outfit: '商人', initial: 'ゼ', color: 0x059669,
    quote: '商人ゼルガだ。よろしく頼む',
    greetLines: ['商人ゼルガだ。良き取引を期待しているよ', '旅の途中で良い品を仕入れてきたんだ'],
    tapLines: ['誠実な商売をモットーにしているのさ', '旅は危険も多いが、実りも大きいよ', '君との縁に感謝しよう'],
    tapMotions: ['act_hohoemu', 'act_egao', 'act_unazuku'],
  },
  // --- looks from the cards (the gallery cards whose model had no entry; card: the card id) ---
  { id: 'green01', card: 12601001, name: 'プラム', outfit: '心からのお礼', initial: 'プ', color: 0x7c6ff0, tapMotions: ['act_egao', 'act_bikkuri', 'act_unazuku'] },
  { id: 'alcor01', card: 13901001, name: 'アルコル', outfit: '過去を捨てた者', initial: 'ア', color: 0x7c6ff0, tapMotions: ['act_hohoemu', 'act_unazuku'] },
  { id: 'lilac01', card: 14201001, name: 'ライラ', outfit: '妖しき夢幻術師', initial: 'ラ', color: 0x7c6ff0, tapMotions: ['act_hohoemu', 'act_unazuku', 'act_odoroku'] },
  { id: 'lilac_spa01', card: 14202001, name: 'ライラ', outfit: '月明かりの温泉', initial: 'ラ', color: 0x7c6ff0, tapMotions: ['act_hohoemu', 'act_unazuku', 'act_odoroku'] },
  { id: 'lilac_bunny01', card: 14203001, name: 'ライラ', outfit: 'シックな宵闇バニー', initial: 'ラ', color: 0x7c6ff0, tapMotions: ['act_hohoemu', 'act_unazuku', 'act_odoroku'] },
  { id: 'mary_robe01', card: 15602001, name: 'メィリィ', outfit: '小さな魔獣使い', initial: 'メ', color: 0x7c6ff0, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'mary_magician01', card: 15603001, name: 'メィリィ', outfit: '魔獣召喚の奇術', initial: 'メ', color: 0x7c6ff0, tapMotions: ['act_egao', 'act_hohoemu', 'act_bikkuri', 'act_unazuku', 'act_odoroku'] },
  { id: 'regulus01', card: 19001001, name: 'レグルス', outfit: '無欲と言い張る強欲', initial: 'レ', color: 0x7c6ff0, tapMotions: ['act_egao', 'act_hohoemu', 'act_unazuku', 'act_odoroku'] },
  { id: 'tesera01', card: 20501001, name: 'ティセラ', outfit: '可能性を広げる精霊', initial: 'テ', color: 0x7c6ff0, tapMotions: ['act_hohoemu', 'act_unazuku', 'act_odoroku'] },
  // --- Pairs: the cards drawn with two models (Home2.Voice.IsPairChara: live2d_filename holds both, '<BR>' between), the
  // first at live2d_root2_left, the second at live2d_root2_right; their lines are said in turn (PairVoiceControl) ---
  { id: 'ramrem_idol01', pair: ['ram_idol01', 'rem_idol01'], card: 22902001, name: 'ラム&レム', outfit: 'アイドル姉妹', initial: 'ラ', color: 0xd27ab0 },
  { id: 'subarubeatrice01', pair: ['subaru_butler02', 'beatrice02'], card: 24902001, name: 'スバル&ベアトリス', outfit: '花火見物の妙案', initial: 'ス', color: 0xc8a050 },
  { id: 'emiliarem_girl_festival01', pair: ['emilia_girl_festival01', 'rem_girl_festival01'], card: 25102001, name: 'エミリア＆レム', outfit: '二人揃ってお雛様', initial: 'エ', color: 0xe08aa0 },
];

// Compute display title for each character
for (const c of CHARACTERS) {
  c.title = c.outfit && c.outfit !== '標準' ? `${c.name}（${c.outfit}）` : c.name;
  c.greetLines ??= [`おかえりなさい！${c.name}です`];
  c.tapLines ??= ['なになに？', 'ふふっ、くすぐったいな', '呼んでくれたの？'];
  c.tapMotions ??= DEFAULT_MOTIONS;
}

const CHAR_BY_ID = new Map(CHARACTERS.map(c => [c.id, c]));

export function getCharacter(id) {
  return CHAR_BY_ID.get(id) || CHARACTERS[0];
}
