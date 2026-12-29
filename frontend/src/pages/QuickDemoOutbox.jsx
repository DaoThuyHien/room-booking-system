import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Empty, ErrorBox, Loading, PageHeading } from "../components/UI";
import { api } from "../lib/api";

export default function QuickDemoOutbox() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api("/outbox", { signal: controller.signal }).then(setRows)
      .catch(failure => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, []);
  const links = rows?.filter(row => row.confirmationToken && row.status === "DEMO_READY");
  return <>
    <PageHeading title="Hộp thư thử" />
    <section className="panel create-panel">
      {error ? <ErrorBox error={error} /> : !links ? <Loading /> : !links.length ?
        <Empty title="Chưa có thư xác nhận đang chờ" description="Mở lại hộp thư sau khi sinh viên gửi yêu cầu." /> :
        <ul>{links.map(row => <li key={row.id}>
          <Link to={`/confirm/${row.requestId}#token=${encodeURIComponent(row.confirmationToken)}`}>
            {row.subject} · Yêu cầu {row.requestId}
          </Link>
        </li>)}</ul>}
    </section>
  </>;
}
