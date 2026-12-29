"""Local SMTP test server. It accepts only example.invalid and never relays."""
from pathlib import Path
from socketserver import StreamRequestHandler, ThreadingTCPServer
from threading import Lock
from uuid import uuid4

INBOX = Path("/capture")
RETRIED = set()
LOCK = Lock()


class SMTPHandler(StreamRequestHandler):
    def reply(self, value):
        self.wfile.write(value.encode("ascii") + b"\r\n")

    def handle(self):
        recipient = ""
        recipients = []
        self.reply("220 StudentHub SMTP test sink")
        while data := self.rfile.readline(65536):
            line = data.decode("ascii", errors="replace").strip()
            command = line.split(" ", 1)[0].upper()
            if command in ("EHLO", "HELO"):
                self.reply("250 StudentHub SMTP test sink")
            elif command == "MAIL":
                recipient = ""
                recipients = []
                self.reply("250 Sender accepted")
            elif command == "RCPT":
                candidate = line.split(":", 1)[1].strip().strip("<>").lower()
                recipients.append(candidate)
                if not candidate.endswith("@example.invalid") or candidate.startswith("permanent-"):
                    self.reply("550 Denied for SMTP test")
                elif candidate.startswith("temporary-"):
                    with LOCK:
                        is_retry = candidate in RETRIED
                        RETRIED.add(candidate)
                    if not is_retry:
                        self.reply("451 Try again in SMTP test")
                    else:
                        recipient = candidate
                        self.reply("250 Recipient accepted")
                else:
                    recipient = candidate
                    self.reply("250 Recipient accepted")
            elif command == "DATA" and recipient:
                self.reply("354 End data with a dot")
                message = bytearray()
                while chunk := self.rfile.readline(65536):
                    if chunk == b".\r\n":
                        name = INBOX / f"{uuid4().hex}.eml"
                        draft = name.with_suffix(".partial")
                        draft.write_bytes(message)
                        draft.rename(name)
                        name.with_suffix(".envelope").write_text("\n".join(recipients),encoding="ascii")
                        if recipient.startswith("uncertain-"):
                            return
                        self.reply("250 Stored in the test sink")
                        break
                    message.extend(chunk[1:] if chunk.startswith(b"..") else chunk)
            elif command == "RSET":
                recipient = ""
                recipients = []
                self.reply("250 Reset")
            elif command == "QUIT":
                self.reply("221 Bye")
                return
            else:
                self.reply("503 Unsupported test command or missing recipient")


if __name__ == "__main__":
    with ThreadingTCPServer(("0.0.0.0", 1025), SMTPHandler) as server:
        server.serve_forever()
