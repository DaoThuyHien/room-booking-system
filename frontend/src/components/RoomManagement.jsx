import React from "react";
import { NavLink } from "react-router-dom";
import { roomManagementTabs } from "../lib/roleWorkspace";
import "./RoomManagement.css";

export default function RoomManagement({ role, children }) {
  return <>
    <nav className="room-management-nav" aria-label="Quản lý mượn phòng">
      {roomManagementTabs[role].map(([label, path]) =>
        <NavLink key={path} to={path}>{label}</NavLink>
      )}
    </nav>
    {children}
  </>;
}
