"use client";

import { useState } from "react";
import { Button } from "../ui/button";
import { trackMilestone } from "../onboarding/track"; // onboarding stream

/** Export PDF (print dialog), copy as email text, download markdown. Text is built on the server and passed in. */
export function BriefActions({ text, markdown, filename }: { text: string; markdown: string; filename: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    trackMilestone("brief_export");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };
  const download = () => {
    trackMilestone("brief_export");
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    // polish stream: two equal buttons on a phone, the download as a quiet line under them, flush left.
    <div className="grid grid-cols-2 items-center gap-3 sm:flex sm:flex-wrap print:hidden">
      <Button variant="primary" onClick={() => {
          trackMilestone("brief_export");
          window.print();
        }}>
        Export PDF
      </Button>
      <Button onClick={copy} aria-live="polite">
        {copied ? "Copied" : "Copy as email"}
      </Button>
      <Button variant="quiet" onClick={download} className="max-sm:col-span-2 max-sm:justify-self-start max-sm:px-0 max-sm:hover:bg-transparent">
        Download .md
      </Button>
    </div>
  );
}
