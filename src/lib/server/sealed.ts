import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// 小さな秘密（アンケート URL のトークンなど）を、サーバーだけが戻せる形で保存するための暗号化（AES-256-GCM）。
// 鍵は環境変数 SURVEY_LINK_SECRET、無ければ Firebase のサービスアカウントの秘密鍵から作る。
// データベースの中身だけが漏れても、URL は分からない。

function key(): Buffer {
  const secret = process.env.SURVEY_LINK_SECRET || process.env.FIREBASE_PRIVATE_KEY || "hotalink-local-development";
  return createHash("sha256").update(`hotalink:sealed:${secret}`).digest();
}

export function seal(text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** 戻せなければ null（鍵が変わった・壊れている） */
export function unseal(sealed: string): string | null {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
