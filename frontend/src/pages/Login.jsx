import React, { useEffect, useRef, useState } from "react";
import { AppWindow, ChevronDown, Eye, EyeOff, Play } from "lucide-react";
import { DemoMark, ErrorBox, SubmitButton, Modal } from "../components/UI";
import { api, TOKEN_KEY } from "../lib/api";
import "./Login.css";

const HISTORY = "studenthub_remembered_accounts";
const MAX_ACCOUNTS = 20;

function rememberedAccounts() {
  try {
    const accounts = JSON.parse(localStorage.getItem(HISTORY));
    return Array.isArray(accounts) ? accounts.filter(item =>
      item && typeof item.email === "string" && typeof item.name === "string" &&
      Number.isFinite(item.usedAt))
      .map(({ email, name, usedAt }) => ({ email, name, usedAt })) : [];
  } catch {
    return [];
  }
}

function rememberAccount(user) {
  const remaining = rememberedAccounts().filter(item =>
    item.email.toLowerCase() !== user.email.toLowerCase());
  const accounts = [{ email: user.email, name: user.fullName, usedAt: Date.now() }, ...remaining];
  try { localStorage.setItem(HISTORY, JSON.stringify(accounts.slice(0, MAX_ACCOUNTS))); } catch { /* Storage is optional. */ }
}

export default function Login({ onLogin }) {
  const [method, setMethod] = useState("");

  return (
    <main className="entry-page">
      <section className="entry-card">
        <DemoMark />
        <h1>Đăng Nhập</h1>
        <p>Chào mừng bạn đến với UET</p>
        <div className="entry-methods">
          {["VNU mail", "UET mail", "tài khoản"].map((name, index) => (
            <button
              key={name}
              onClick={() => setMethod(name)}
            >
              {index === 0 && (
                <span aria-hidden="true" className="google-mark">
                  G
                </span>
              )}
              {index === 1 && <span aria-hidden="true" className="ms-mark" />}
              Đăng nhập với {name}
            </button>
          ))}
        </div>
        <button className="account-help" onClick={() => setMethod("help")}>
          Hỗ trợ tài khoản
        </button>
        <div className="app-downloads">
          <strong>Tải ứng dụng</strong>
          <div>
            <a href="https://play.google.com/store/apps/details?id=vn.edu.uet.studenthub">
              <img
                src="/qr-android.png"
                alt="Mã QR StudentHub UET trên Google Play"
              />
              <span>
                <Play size={15} />
                Android
              </span>
            </a>
            <a href="https://apps.apple.com/vn/app/studenthub-uet/id6794261529">
              <img
                src="/qr-ios.png"
                alt="Mã QR StudentHub UET trên App Store"
              />
              <span>
                <AppWindow size={15} />
                iOS
              </span>
            </a>
          </div>
        </div>
        <footer>© UET-VNU · Bản demo học phần</footer>
      </section>
      <section className="entry-art" aria-hidden="true">
        <div className="uet-lettering">
          <b>UET</b>
          <strong>Student</strong>
          <span>HUB</span>
        </div>
        <div className="campus-mosaic">
          {[0, 1, 2, 3].map((i) => (
            <i key={i} />
          ))}
        </div>
      </section>
      {method === "help" && <Modal title="Hỗ trợ tài khoản" onClose={() => setMethod("")}>
        <p>Nhập email, mật khẩu của tài khoản học phần đã được cấp.</p>
      </Modal>}
      {method && method !== "help" &&
        <LoginForm method={method} onLogin={onLogin} onClose={() => setMethod("")} />}
    </main>
  );
}

function LoginForm({ method, onLogin, onClose }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const field = useRef(null);
  const username = useRef(null);
  const password = useRef(null);
  const accounts = rememberedAccounts().sort((a, b) => b.usedAt - a.usedAt);

  function closeList() {
    setOpen(false);
    setActive(-1);
  }
  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!field.current?.contains(event.target)) closeList();
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function choose(account) {
    username.current.focus();
    if (username.current.value.trim().toLowerCase() !== account.email.toLowerCase()) password.current.value = "";
    username.current.value = account.email;
    closeList();
  }

  function move(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      closeList();
    }
    if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault();
      choose(accounts[active]);
    }
    if (accounts.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      setOpen(true);
      setActive(index => event.key === "ArrowDown" ? (index + 1) % accounts.length :
        (index <= 0 ? accounts.length - 1 : index - 1));
    }
  }

  async function login(event) {
    event.preventDefault();
    if (pending.current) return;
    const form = new FormData(event.currentTarget);
    pending.current = true;
    setBusy(true);
    setError("");
    closeList();
    try {
      const data = await api("/auth/login", {
        method: "POST",
        body: { email: form.get("username").trim(), password: form.get("password") },
      });
      if (!data?.token || !data?.user) throw new Error("Chưa thể hoàn tất đăng nhập. Vui lòng thử lại.");
      localStorage.setItem(TOKEN_KEY, data.token);
      rememberAccount(data.user);
      onLogin(data.user, data.sessionDeadline, data.token);
    } catch (failure) {
      setError(failure.message === "Failed to fetch" ?
        "Chưa kết nối được với dịch vụ. Vui lòng thử lại." : failure.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <Modal className="account-modal" title="Đăng nhập tài khoản" onClose={() => !pending.current && onClose()}>
    <form className="account-form" method="post" onSubmit={login}>
      {method !== "tài khoản" && <p className="account-method">{method} · Phương thức mô phỏng</p>}
      <label htmlFor="demo-email">Tài khoản / email</label>
      <div ref={field} className="account-input" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeList();
      }}>
        <input type="email" id="demo-email" name="username" ref={username} autoComplete="username"
          required maxLength={150} disabled={busy} role="combobox" aria-autocomplete="list" aria-expanded={open && !!accounts.length}
          aria-controls={open && accounts.length ? "remembered-accounts" : undefined}
          aria-activedescendant={open && active >= 0 ? "remembered-account-" + active : undefined}
          onFocus={event => { if (!event.target.matches(":autofill")) setOpen(true); }}
          onClick={event => { if (!event.target.matches(":autofill")) setOpen(true); }}
          onInput={closeList} onKeyDown={move} />
        <button type="button" className="account-field-icon" aria-label="Tài khoản đã ghi nhớ"
          aria-expanded={open && !!accounts.length} disabled={busy || !accounts.length}
          onClick={() => { setOpen(!open); setActive(-1); }}>
          <ChevronDown size={17} aria-hidden="true" />
        </button>
        {open && accounts.length > 0 && <ul id="remembered-accounts" className="account-suggestions" role="listbox" aria-label="Tài khoản đã ghi nhớ">
          {accounts.map((account, index) => <li key={account.email} role="option" id={"remembered-account-" + index}
            aria-selected={active === index} onMouseDown={event => event.preventDefault()} onClick={() => choose(account)}>
            <strong>{account.name}</strong><span>{account.email}</span>
          </li>)}
        </ul>}
      </div>
      <label htmlFor="demo-password">Mật khẩu</label>
      <div className="account-input">
        <input type={showPassword ? "text" : "password"} id="demo-password" name="password" ref={password}
          autoComplete="current-password" required maxLength={200} disabled={busy} />
        <button type="button" className="account-field-icon" disabled={busy}
          aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"} onClick={() => setShowPassword(value => !value)}>
          {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      <ErrorBox error={error} />
      <SubmitButton type="submit" busy={busy}>Đăng nhập</SubmitButton>
    </form>
  </Modal>;
}
