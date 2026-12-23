// Ботын илгээх зурвасын дотоод хэлбэр. Messenger рүү хөрвүүлэх нь messenger.ts-д.
export type Button = { kind: 'url'; title: string; url: string } | { kind: 'postback'; title: string; payload: string };
export interface Reply {
  title: string;
  payload: string;
}
export interface OutMessage {
  text: string;
  /** Зурвасын доор үлддэг товч, 3 хүртэл. */
  buttons?: Button[];
  /** Дараагийн зурвас хүртэл харагдах товч, 13 хүртэл. */
  replies?: Reply[];
}
