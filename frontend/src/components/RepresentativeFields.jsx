import React, { useEffect, useRef, useState } from "react";
import { GraduationCap, UsersRound, Building2 } from "lucide-react";
import { api } from "../lib/api";
import { formatClubName } from "../lib/clubName";
import { ErrorBox, Notice } from "./UI";
import "./RepresentativeFields.css";

const types = [["CLASS","Lớp",GraduationCap],["CLUB","Câu lạc bộ",UsersRound],["OTHER","Khác",Building2]];

function ClubPicker({ value, change }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState({ state:"loading", rows:[] });
  const [active, setActive] = useState(-1);
  const [retry, setRetry] = useState(0);
  const query = value.clubLabel || "";
  const list = useRef(null);
  useEffect(() => {
    if (!open) return;
    let current = true;
    const controller = new AbortController();
    setActive(-1);
    setSearch({state:"loading", rows:[]});
    const timeout = setTimeout(async () => {
      try {
        const rows = await api("/academic/clubs?q="+encodeURIComponent(query), {signal:controller.signal});
        if (current) setSearch({state:"loaded", rows});
      } catch (error) {
        if (current) setSearch({state:"error", rows:[], error:error.message});
      }
    }, query ? 120 : 0);
    return () => { current=false; clearTimeout(timeout); controller.abort(); };
  }, [open, query, retry]);
  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({block:"nearest"});
  }, [active]);
  function select(row) {
    change({...value, clubId:row.organizationId, clubLabel:row.organizationName,
      ...(value.clubId && value.clubId!==row.organizationId ? {signerName:"", signerEmail:""} : {})});
    setOpen(false);
  }
  function keyDown(event) {
    if (event.key==="Escape") { setOpen(false); return; }
    if (event.key==="ArrowDown" || event.key==="ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const n=search.rows.length;
      if (n) setActive(index => event.key==="ArrowDown" ? (index+1)%n : (index<=0?n-1:index-1));
    } else if (event.key==="Enter" && open) {
      event.preventDefault();
      if (search.rows[active]) select(search.rows[active]);
    }
  }
  return <div className="club-picker" onBlur={e => {if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);}}>
    <label htmlFor="club-query">Tên câu lạc bộ <span className="required">*</span></label>
    <input id="club-query" role="combobox" aria-autocomplete="list" autoComplete="off" required
      aria-expanded={open} aria-controls="club-options" aria-activedescendant={open && active>=0 ? "club-option-"+active : undefined}
      value={value.clubId ? formatClubName(query) : query} placeholder="Nhập tên để tìm câu lạc bộ" onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)}
      onKeyDown={keyDown} onChange={e=>{
        change({...value,clubLabel:e.target.value,clubId:null,...(value.clubId ? {signerName:"",signerEmail:""} : {})});
        setActive(-1); setSearch({state:"loading",rows:[]}); setOpen(true);
      }}/>
    {open && <div className="club-suggestions">
      {search.state==="loading" && <p role="status">Đang tải câu lạc bộ…</p>}
      {search.state==="error" && <ErrorBox error={search.error} onRetry={()=>setRetry(n=>n+1)}/>}
      {search.state==="loaded" && !search.rows.length && <p role="status">Không tìm thấy câu lạc bộ.</p>}
      <ul id="club-options" role="listbox" aria-label="Gợi ý câu lạc bộ" ref={list}>
        {search.rows.map((row,i)=><li role="option" id={"club-option-"+i} key={row.organizationId}
          aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>select(row)}>{formatClubName(row.organizationName)}</li>)}
      </ul>
    </div>}
  </div>;
}

export function representativePayload(value) {
  if (value.type==="CLASS") return {type:"CLASS"};
  const signer = {signerName:value.signerName?.trim(), signerEmail:value.signerEmail?.trim()};
  return value.type==="CLUB" ? {type:"CLUB", clubId:value.clubId, ...signer}
    : {type:"OTHER", groupName:value.groupName?.trim(), signerRole:value.signerRole?.trim(), ...signer};
}

export function representativeReady(value, profile) {
  if (value.type==="CLASS") return !!profile?.classCode && !!profile.advisorName && !!profile.advisorEmail;
  if (!value.signerName?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.signerEmail?.trim() || "")) return false;
  return value.type==="CLUB" ? !!value.clubId : !!value.groupName?.trim() && !!value.signerRole?.trim();
}

export default function RepresentativeFields({value,change,profile,profileError,retryProfile}) {
  const kind=value.type;
  function field(key,label,maxLength,type="text") {
    return <label>{label} <span className="required">*</span>
      <input type={type} required maxLength={maxLength} value={value[key] || ""}
        onChange={e=>change({...value,[key]:e.target.value})}/>
    </label>;
  }
  return <section className="form-section representative-fields" aria-labelledby="rep-heading">
    <div className="section-heading"><h3 id="rep-heading">Đối tượng đại diện</h3></div>
    <div className="segmented" role="group" aria-label="Đối tượng đại diện">
      {types.map(([type,label,Icon])=><button type="button" key={type} aria-pressed={kind===type}
        className={kind===type?"selected":""} onClick={()=>{if(kind!==type) change({type});}}>
        <Icon size={18}/>{label}</button>)}
    </div>
    {kind==="CLASS" ? <>
      {profileError ? <ErrorBox error={profileError} onRetry={retryProfile}/> :
        !profile && <p role="status">Đang tra cứu lớp và GVCN…</p>}
      <div className="form-grid three">
        <label>Lớp khóa học<input id="profile-class" readOnly value={profile?.classCode || ""}/></label>
        <label>Họ và tên GVCN<input readOnly value={profile?.advisorName || ""}/></label>
        <label>Email GVCN<input readOnly value={profile?.advisorEmail || ""}/></label>
      </div>
    </> : <>
      <div className="form-grid two">
        {kind==="CLUB" ? <ClubPicker value={value} change={change}/> : field("groupName","Tên nhóm / Lab",150)}
        {field("signerName",kind==="CLUB"?"Họ và tên chủ nhiệm CLB":"Họ và tên giảng viên phụ trách",250)}
        {kind==="OTHER" && field("signerRole","Vai trò giảng viên phụ trách",150)}
        {field("signerEmail",kind==="CLUB"?"Email chủ nhiệm CLB":"Email giảng viên phụ trách",254,"email")}
      </div>
      <Notice>Hệ thống đối chiếu người xác nhận và quyền đại diện với phân công của đơn vị khi gửi đơn.</Notice>
    </>}
  </section>;
}
