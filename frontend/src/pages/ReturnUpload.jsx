import React, { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { ErrorBox, SubmitButton } from "../components/UI";
import { formatDateTime } from "../lib/api";

const MB = 1024 * 1024;
const allowed = ["image/png", "image/jpeg"];
function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("Không đọc được ảnh. Vui lòng chọn lại."));
    reader.readAsDataURL(file);
  });
}

export default function ReturnUpload({ row, send, disabled }) {
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const input = useRef(null);
  function add(selected) {
    if (!selected.length || disabled || submitting.current) return;
    const rejected = selected.find(file => !allowed.includes(file.type) || !file.size || file.size > 5 * MB);
    if (rejected) {
      setError(`${rejected.name}: Chọn ảnh PNG hoặc JPEG hợp lệ, tối đa 5 MB mỗi ảnh.`);
      return;
    }
    const next = [...files, ...selected];
    if (next.reduce((total, file) => total + file.size, 0) > 20 * MB) {
      setError("Tổng dung lượng ảnh không được vượt 20 MB.");
      return;
    }
    setError("");
    setFiles(next);
  }
  async function submit(event) {
    event.preventDefault();
    if (disabled || submitting.current) return;
    if (!files.length) {
      setError("Thêm ít nhất một ảnh minh chứng hợp lệ.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await send("RETURN", { note: note.trim(), photos: await Promise.all(files.map(encode)) });
    } catch (failure) {
      setError(failure.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return <form className="return-upload" onSubmit={submit}>
    <h4>Trả phòng</h4>
    <p>{row.roomName} · Phiên {formatDateTime(row.startAt)} · Kết thúc {formatDateTime(row.endAt)}</p>
    <div className="return-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      add(Array.from(event.dataTransfer.files));
    }}>
      <ImagePlus size={22} aria-hidden="true" />
      <span>Kéo thả ảnh vào đây</span>
      <input hidden ref={input} type="file" multiple accept={allowed.join(",")}
        onChange={event => { add(Array.from(event.target.files)); event.target.value = ""; }} />
      <button type="button" className="button button-secondary button-small" disabled={disabled || busy}
        onClick={() => input.current.click()}>{files.length ? "Thêm ảnh" : "Chọn ảnh"}</button>
      <small>PNG hoặc JPEG</small>
    </div>
    {!!files.length && <ul className="return-upload-files">
      {files.map((file, index) => <li key={index}>
        <Preview file={file} />
        <span title={file.name}>{file.name}</span>
        <button type="button" className="text-button" disabled={disabled || busy}
          aria-label={"Xóa " + file.name} onClick={() => {
            setFiles(files.filter((_, item) => item !== index)); setError("");
          }}>Xóa</button>
      </li>)}
    </ul>}
    <label>Ghi chú (không bắt buộc)<textarea rows={2} maxLength={2000} value={note}
      onChange={event => setNote(event.target.value)} disabled={disabled || busy} /></label>
    <ErrorBox error={error} />
    <SubmitButton type="submit" busy={busy} disabled={disabled}>Gửi yêu cầu trả phòng</SubmitButton>
  </form>;
}

function Preview({ file }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const source = URL.createObjectURL(file);
    setUrl(source);
    return () => URL.revokeObjectURL(source);
  }, [file]);
  return url && <img src={url} alt="" />;
}
