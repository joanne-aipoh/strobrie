import { useMemo } from "react";
// The sorter is a self-contained tool (its own HTML/CSS/JS). We load it as a
// raw string and run it inside an iframe so its global ids and document-level
// listeners stay isolated from the rest of Flow. It persists to the Flow API
// (/api/pos/menu-picks) via the API base we inject below.
import rawHtml from "../menuSorter.html?raw";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export default function MenuSorter() {
  const srcDoc = useMemo(() => {
    const inject = `<script>window.__API_BASE__=${JSON.stringify(API_BASE)}</script>`;
    return rawHtml.replace("</head>", `${inject}</head>`);
  }, []);

  return (
    <iframe
      title="Menu sorter"
      srcDoc={srcDoc}
      allow="clipboard-write"
      style={{
        display: "block",
        width: "100%",
        height: "calc(100dvh - 130px)",
        minHeight: 480,
        border: "1px solid var(--line)",
        borderRadius: 12,
        background: "#fff",
      }}
    />
  );
}
