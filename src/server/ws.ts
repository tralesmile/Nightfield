// A small WebSocket server (RFC 6455, text frames only) so the prototype needs no npm packages.
// Swap for Colyseus once the game loop is proven.

import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 64 * 1024;

export class Socket {
  private buf = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private fragmentBytes = 0;
  private closed = false;
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};

  constructor(private sock: Duplex) {
    sock.on("data", (d: Buffer) => this.receive(d));
    sock.on("close", () => this.finish());
    sock.on("error", () => this.finish());
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  send(text: string): void {
    if (this.closed) return;
    const payload = Buffer.from(text, "utf8");
    this.sock.write(Buffer.concat([frameHeader(0x1, payload.length), payload]));
  }

  close(): void {
    if (this.closed) return;
    try {
      this.sock.write(frameHeader(0x8, 0));
      this.sock.end();
    } catch {
      /* already gone */
    }
    this.finish();
  }

  private finish(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose();
  }

  private receive(data: Buffer): void {
    this.buf = Buffer.concat([this.buf, data]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        const big = this.buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE)) return this.close();
        len = Number(big);
        off = 10;
      }
      if (len > MAX_MESSAGE) return this.close();
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      const mask = masked ? this.buf.subarray(off, off + 4) : null;
      const payload = Buffer.from(this.buf.subarray(off + maskLen, off + maskLen + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + maskLen + len);

      if (opcode === 0x8) return this.close();
      if (opcode === 0x9) {
        this.sock.write(Buffer.concat([frameHeader(0xa, payload.length), payload]));
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        this.fragments.push(payload);
        this.fragmentBytes += payload.length;
        // A message split into many small fragments must still respect the size limit.
        if (this.fragmentBytes > MAX_MESSAGE) return this.close();
        if (fin) {
          const text = Buffer.concat(this.fragments).toString("utf8");
          this.fragments = [];
          this.fragmentBytes = 0;
          try {
            this.onMessage(text);
          } catch (err) {
            console.error("message handler error", err);
          }
        }
      }
    }
  }
}

function frameHeader(opcode: number, len: number): Buffer {
  if (len < 126) return Buffer.from([0x80 | opcode, len]);
  if (len < 65536) {
    const h = Buffer.alloc(4);
    h[0] = 0x80 | opcode;
    h[1] = 126;
    h.writeUInt16BE(len, 2);
    return h;
  }
  const h = Buffer.alloc(10);
  h[0] = 0x80 | opcode;
  h[1] = 127;
  h.writeBigUInt64BE(BigInt(len), 2);
  return h;
}

/** Completes the HTTP upgrade handshake; returns null if the request is not a WebSocket request. */
export function acceptUpgrade(req: IncomingMessage, sock: Duplex): Socket | null {
  const key = req.headers["sec-websocket-key"];
  if (typeof key !== "string" || (req.headers.upgrade ?? "").toLowerCase() !== "websocket") {
    sock.destroy();
    return null;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  sock.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  return new Socket(sock);
}
