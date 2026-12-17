import { Client, type ConnectConfig, type SFTPWrapper } from "ssh2";
import { isIP } from "node:net";

export type CatalogSftpAccess = { uri: string; password: string; fingerprint?: string };
export class CatalogSftpError extends Error {}

export function parseCatalogSftpUri(uri: string) {
  let url: URL;
  try { url = new URL(uri); } catch { throw new CatalogSftpError("OpenAI chưa trả địa chỉ SFTP hợp lệ."); }
  const host = url.hostname.toLowerCase();
  const port = Number(url.port || 22);
  if (url.protocol !== "sftp:" || !url.username || url.password || url.search || url.hash ||
      (url.pathname && url.pathname !== "/") || !/^[a-z0-9.-]+$/.test(host) ||
      isIP(host) || !host.includes(".") || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new CatalogSftpError("Địa chỉ SFTP do OpenAI trả về không được hỗ trợ.");
  }
  let username: string;
  try { username = decodeURIComponent(url.username); } catch { throw new CatalogSftpError("Tên kết nối SFTP không hợp lệ."); }
  if (!/^[A-Za-z0-9._@~-]{1,255}$/.test(username)) throw new CatalogSftpError("Tên kết nối SFTP không hợp lệ.");
  return { host, port, username };
}

export function sshFingerprint(hex: string) {
  if (!/^[a-f0-9]{64}$/i.test(hex)) return "";
  return `SHA256:${Buffer.from(hex, "hex").toString("base64").replace(/=+$/, "")}`;
}

type Operation = "probe" | "verify" | "upload";
export function writeCatalogFile(sftp: Pick<SFTPWrapper, "writeFile">, csv: string, done: (error?: Error) => void) {
  const data = Buffer.from(csv, "utf8");
  // OpenAI's documented SFTP workflow uploads the CSV directly to the root.
  // A server may detect a completed write without detecting a later rename.
  sftp.writeFile("catalog.csv", data, (error) => done(error ? new CatalogSftpError("Không tải được tệp lên SFTP.") : undefined));
}
export function catalogSftpOperation(access: CatalogSftpAccess, operation: Operation, csv?: string): Promise<string> {
  const destination = parseCatalogSftpUri(access.uri);
  if (operation !== "probe" && (!access.password || !/^SHA256:[A-Za-z0-9+/]{43}$/.test(access.fingerprint || ""))) {
    return Promise.reject(new CatalogSftpError("Chưa xác nhận dấu vân tay máy chủ SFTP."));
  }
  if (operation === "upload" && !csv) return Promise.reject(new CatalogSftpError("Không gửi nguồn rỗng."));
  return new Promise((resolve, reject) => {
    const client = new Client();
    let fingerprint = "";
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true; clearTimeout(timeout); client.end();
      if (error) reject(error); else resolve(fingerprint || access.fingerprint || "");
    };
    const timeout = setTimeout(() => finish(new CatalogSftpError("Kết nối SFTP quá thời gian chờ.")), 90_000);
    const options: ConnectConfig = {
      ...destination, readyTimeout: 15_000, hostHash: "sha256",
      hostVerifier: (hex: string) => {
        fingerprint = sshFingerprint(hex);
        return operation !== "probe" && Boolean(fingerprint) && fingerprint === access.fingerprint;
      },
      ...(operation === "probe" ? {} : { password: access.password }),
    };
    client.on("error", () => {
      if (operation === "probe" && fingerprint) finish();
      else finish(new CatalogSftpError(fingerprint && fingerprint !== access.fingerprint
        ? "Dấu vân tay máy chủ SFTP đã thay đổi. Dừng gửi và kiểm tra kết nối."
        : "Không kết nối được SFTP. Kiểm tra quyền và thông tin kết nối OpenAI."));
    });
    client.on("close", () => {
      if (!finished) {
        if (operation === "probe" && fingerprint) finish();
        else finish(new CatalogSftpError("Kết nối SFTP bị đóng trước khi hoàn tất."));
      }
    });
    client.on("ready", () => {
      if (operation === "verify") { finish(); return; }
      if (operation !== "upload") { finish(new CatalogSftpError("Không xác minh được máy chủ SFTP.")); return; }
      client.sftp((error, sftp: SFTPWrapper) => {
        if (error) { finish(new CatalogSftpError("Không mở được thư mục SFTP.")); return; }
        writeCatalogFile(sftp, csv!, (uploadError) => finish(uploadError));
      });
    });
    try { client.connect(options); }
    catch { finish(new CatalogSftpError("Không mở được kết nối SFTP.")); }
  });
}
