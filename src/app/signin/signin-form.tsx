"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

export const inputClass =
  "h-11 w-full border border-line bg-paper px-3 text-[1rem] text-ink transition-colors duration-(--duration-quick) placeholder:text-ink-3 hover:border-ink-3 focus:border-ink focus:outline-none";

export function SignInForm({
  mode,
  next,
  microsoft,
  initialError,
}: {
  mode: "signin" | "setup";
  next: string;
  microsoft: boolean;
  initialError?: string;
}) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState(initialError ?? "");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (mode === "setup" && pw !== pw2) return setError("The two passphrases do not match.");
    setBusy(true);
    try {
      const res = await fetch(mode === "setup" ? "/api/auth/setup" : "/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passphrase: pw }),
      });
      if (res.ok) {
        window.location.assign(next);
        return;
      }
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error ?? "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5 border-t border-ink pt-6" noValidate>
      {/* Password managers want a username next to the password; this one is the fixed owner. */}
      <input type="text" name="username" autoComplete="username" defaultValue="GTMx owner" tabIndex={-1} aria-hidden className="sr-only" />
      <label className="flex flex-col gap-2">
        <span className="micro">Passphrase</span>
        <span className="relative block">
          <input
            type={show ? "text" : "password"}
            name="passphrase"
            autoComplete={mode === "setup" ? "new-password" : "current-password"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            autoFocus
            required
            minLength={mode === "setup" ? 12 : undefined}
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            className={`${inputClass} pr-16`}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            className="absolute inset-y-0 right-0 flex min-w-14 items-center justify-center px-3 text-small font-semibold text-ink-2 hover:text-ink"
          >
            {show ? "Hide" : "Show"}
          </button>
        </span>
        {mode === "setup" && <span className="text-small text-ink-3">At least 12 characters. A short sentence is easy to remember.</span>}
      </label>
      {mode === "setup" && (
        <label className="flex flex-col gap-2">
          <span className="micro">Repeat passphrase</span>
          <input type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} className={inputClass} />
        </label>
      )}
      <p role="alert" aria-live="polite" className={`min-h-5 text-small font-medium ${error ? "text-signal" : ""}`}>
        {error}
      </p>
      <Button type="submit" variant="primary" disabled={busy || !pw}>
        {busy ? "Checking…" : mode === "setup" ? "Set passphrase and continue" : "Sign in"}
      </Button>
      {microsoft && mode === "signin" && (
        <>
          <div className="micro flex items-center gap-3 before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">or</div>
          <a
            href="/api/auth/microsoft"
            className="inline-flex h-11 items-center justify-center gap-3 border border-ink px-4 font-semibold transition-colors duration-(--duration-quick) hover:bg-ink hover:text-paper"
          >
            <span aria-hidden className="grid size-3.5 grid-cols-2 gap-px">
              <span className="bg-current" />
              <span className="bg-current" />
              <span className="bg-current" />
              <span className="bg-current" />
            </span>
            Sign in with Microsoft
          </a>
        </>
      )}
    </form>
  );
}
