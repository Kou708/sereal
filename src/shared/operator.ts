/**
 * 運営者情報。
 * 未確定の項目は null のままにする（架空の内容を入れない）。null の項目は各ページで「未定」と表示する。
 * 確定したらここを書き換えてデプロイする。
 */
export interface OperatorInfo {
  /** 運営者（事業者）の名称 */
  name: string | null;
  /** 運営統括責任者 */
  representative: string | null;
  /** 所在地 */
  address: string | null;
  /** 電話番号 */
  phone: string | null;
  /** 一般の問い合わせ先（メールアドレスまたはフォームのURL） */
  contact: string | null;
  /** 権利者からの問い合わせ専用の連絡先（メールアドレスまたはフォームのURL） */
  rightsContact: string | null;
  /** 利用規約の施行日（YYYY-MM-DD） */
  termsEffectiveDate: string | null;
  /** プライバシーポリシーの制定日（YYYY-MM-DD） */
  privacyEffectiveDate: string | null;
  /** 準拠法・管轄裁判所 */
  jurisdiction: string | null;
  /** 有料サービスを提供しているか */
  paidService: boolean;
}

export const OPERATOR: OperatorInfo = {
  name: null,
  representative: null,
  address: null,
  phone: null,
  contact: null,
  rightsContact: null,
  termsEffectiveDate: null,
  privacyEffectiveDate: null,
  jurisdiction: null,
  paidService: false,
};

/** 不具合・ご意見の窓口（公開。現在ある唯一の窓口） */
export const ISSUES_URL = 'https://github.com/Kou708/sereal/issues';

export const PENDING = '未定（運営者の確定後に記載します）';
