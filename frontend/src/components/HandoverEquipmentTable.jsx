import React from "react";
import { StatusBadge } from "./UI";

export default function HandoverEquipmentTable({ devices }) {
  if (!devices.length) return <p>Biên bản chưa ghi nhận thiết bị bàn giao.</p>;
  return <div className="p2-table-scroll">
    <table className="requests-table handover-equipment-table">
      <thead><tr><th scope="col">Thiết bị</th><th scope="col">Số lượng</th><th scope="col">Tình trạng</th></tr></thead>
      <tbody>{devices.map((device, index) => {
        const condition = device.condition?.trim();
        const tone = condition?.toLocaleLowerCase("vi") === "tốt" ? "green" : condition ? "amber" : "gray";
        return <tr key={index}>
          <th scope="row">{device.name}</th><td>{device.quantity ?? "—"}</td>
          <td><StatusBadge status={condition || "Chưa ghi nhận"} tone={tone} /></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
