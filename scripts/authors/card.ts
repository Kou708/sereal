/** 図書カード（青空文庫）から作家データ・初出年を読む共有ヘルパー */

export interface PersonData {
  /** 青空文庫の人物ID（6桁） */
  personId: string;
  name: string;
  kana: string;
  born?: string;
  died?: string;
  /** 作家別作品リストURL */
  aozoraUrl: string;
}

const cell = (html: string, label: string) => {
  const m = new RegExp(`<td class="header">${label}：</td><td>(.*?)</td>`, 's').exec(html);
  return m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '';
};

/** 「作家データ」表（分類が著者のもの）を読む。見つからなければ null */
export function readPerson(cardHtml: string): PersonData | null {
  const section = cardHtml.split('<h2>作家データ</h2>')[1]?.split('</table>')[0];
  if (!section) return null;
  const link = /href="[^"]*index_pages\/person(\d+)\.html"/.exec(section);
  if (!link) return null;
  const personId = link[1].padStart(6, '0');
  const year = (v: string) => /^(\d{4})-/.exec(v)?.[1];
  return {
    personId,
    name: cell(section, '作家名').replace(/\s+/g, ''),
    kana: cell(section, '作家名読み'),
    born: year(cell(section, '生年')),
    died: year(cell(section, '没年')),
    aozoraUrl: `https://www.aozora.gr.jp/index_pages/person${Number(personId)}.html`,
  };
}

export const authorIdOf = (personId: string) => `aozora-person-${personId}`;

const ERA: Record<string, number> = { 明治: 1867, 大正: 1911, 昭和: 1925 };

/** 初出情報の先頭の「YYYY（元号N）」から初出年を取る。元号との整合が取れた場合のみ返す */
export function publishedYear(firstPublication: string): string | undefined {
  const head = firstPublication.split('作品について')[0];
  const m = /(1[89]\d\d)\s*（(明治|大正|昭和)\s*(\d+|元)\s*(?:年)?）/.exec(head);
  if (!m) return undefined;
  const n = m[3] === '元' ? 1 : Number(m[3]);
  return ERA[m[2]] + n === Number(m[1]) ? m[1] : undefined;
}
