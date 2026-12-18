"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import "./onboarding.css";

export type WelcomeProps = {
  profile: { name: string; emailSignature: string; defaultLanguage: "en" | "fi"; timeZone: string; sells?: string };
  goal: number;
  presets: { key: string; name: string; description: string; total: number; installed: number }[];
  /** True when opened again from Settings: finishing saves, but the first-run flag is already set. */
  replay: boolean;
};

const field =
  "h-11 w-full border border-line bg-paper px-3 text-[1rem] text-ink transition-colors duration-(--duration-quick) placeholder:text-ink-3 hover:border-ink-3 focus:border-ink focus:outline-none";

const STEPS = [
  { title: "Today tells you who to contact, and why.", body: "Every morning GTMx picks the few people worth a message and says why now: a deadline, a new role, a reply you owe. No list to dig through." },
  { title: "Drafts that sound like you, never generic.", body: "Each draft cites facts you can check and learns from what you actually send. You read it, change it, and send it from Outlook yourself." },
  { title: "Log a call by speaking.", body: "Tap the microphone after a call and say what happened. GTMx fills in the outcome, the next step and the date, and you confirm." },
  { title: "Make it yours.", body: "Five answers, all editable later in Settings. They shape every draft and every suggestion." },
] as const;

/** Small, honest pictures of the product, drawn with type and hairlines. Decorative. */
function Picture({ step }: { step: number }) {
  if (step === 0)
    return (
      <div aria-hidden className="flex flex-col gap-3 bg-ink p-6 text-paper">
        <span className="micro text-signal-on-ink">Next best move</span>
        <span className="font-display text-[1.5rem] leading-[1.1] font-semibold tracking-[-0.02em]">
          Mira Salo<span className="font-normal text-[#bdbdbd]"> · Harbour Freight</span>
        </span>
        <span className="text-[#bdbdbd]">New finance director since October. No one has written to her yet.</span>
        <span className="mt-1 flex h-11 w-28 items-center justify-center bg-paper font-semibold text-ink">Draft</span>
      </div>
    );
  if (step === 1)
    return (
      <div aria-hidden className="flex flex-col gap-3 border border-ink p-6">
        <span className="micro">Draft · email</span>
        <span className="font-semibold">Harbour Freight and the Rotterdam depot</span>
        <span className="leading-relaxed text-ink-2">
          Hi Mira, I read that the Rotterdam depot opened in October. Teams that grow this way usually find the invoice flow is the first thing to strain.
        </span>
        <span className="flex gap-4 border-t border-rule pt-3 text-small text-ink-3">
          <span>2 facts cited</span>
          <span>Your voice</span>
          <span>Nothing sent</span>
        </span>
      </div>
    );
  if (step === 2)
    return (
      <div aria-hidden className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-ink text-paper">
            <Icon name="mic" size={24} />
          </span>
          <span className="leading-snug text-ink-2">“Spoke with Mira, she wants a proposal by Friday.”</span>
        </div>
        <dl className="grid grid-cols-[6rem_1fr] gap-y-2 border-t border-ink pt-3 text-small">
          <dt className="micro">Outcome</dt>
          <dd>Interested</dd>
          <dt className="micro">Next step</dt>
          <dd>Send proposal</dd>
          <dt className="micro">Due</dt>
          <dd>Friday</dd>
        </dl>
      </div>
    );
  return null;
}

export function Welcome({ profile, goal, presets, replay }: WelcomeProps) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [name, setName] = useState(profile.name);
  const [lang, setLang] = useState(profile.defaultLanguage);
  const [sells, setSells] = useState(profile.sells ?? "");
  const [weekly, setWeekly] = useState(String(goal));
  const [wanted, setWanted] = useState<Record<string, boolean>>(() => Object.fromEntries(presets.map((p) => [p.key, p.installed > 0])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const head = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  const last = STEPS.length - 1;

  // Keep the overlay the only thing a keyboard or screen reader can reach.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els: Element[] = [];
    for (let n: Element | null = root.current; n && n !== document.body; n = n.parentElement) {
      for (const sib of Array.from(n.parentElement?.children ?? [])) {
        if (sib !== n && !sib.hasAttribute("inert") && sib.tagName !== "SCRIPT") {
          sib.setAttribute("inert", "");
          els.push(sib);
        }
      }
    }
    return () => els.forEach((e) => e.removeAttribute("inert"));
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    head.current?.focus({ preventScroll: true });
  }, [i]);

  const go = (n: number) => {
    if (n < 0 || n > last || n === i) return;
    setDir(n > i ? "next" : "prev");
    setI(n);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function post(body: unknown) {
    const r = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error();
  }

  async function skip() {
    setBusy(true);
    try {
      if (!replay) await post({ action: "welcome_done", skipped: true });
    } catch {
      /* leaving matters more than the flag; Today will offer the tour again */
    }
    router.replace("/");
    router.refresh();
  }

  async function finish() {
    setError("");
    const g = Number(weekly);
    if (!Number.isInteger(g) || g < 1 || g > 500) return setError("Pick a weekly goal between 1 and 500 messages.");
    setBusy(true);
    try {
      const save = await fetch("/api/settings/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...profile, name: name.trim(), defaultLanguage: lang, sells: sells.trim() }),
      });
      if (!save.ok) throw new Error();
      for (const p of presets) {
        const had = p.installed > 0;
        if (wanted[p.key] !== had) {
          const r = await fetch("/api/drivers/presets", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ key: p.key, action: wanted[p.key] ? "install" : "remove" }),
          });
          if (!r.ok) throw new Error();
        }
      }
      await post({ action: "goal", goal: g });
      await post({ action: "welcome_done", skipped: false });
      router.replace("/");
      router.refresh();
    } catch {
      setBusy(false);
      setError("That did not save. Check your connection and try again.");
    }
  }

  const step = STEPS[i];

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label="Welcome to GTMx" className="fixed inset-0 z-[90] flex flex-col overflow-y-auto bg-paper">
      <div className="mx-auto flex w-full max-w-[85rem] flex-1 flex-col px-5 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-8 lg:px-10 lg:pt-8">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="size-3.5 bg-signal" />
            <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
          </div>
          <button
            type="button"
            onClick={skip}
            disabled={busy}
            className="flex h-11 items-center px-3 font-semibold text-ink-2 underline-offset-4 transition-colors duration-(--duration-quick) hover:text-ink hover:underline disabled:opacity-40"
          >
            Skip
          </button>
        </div>

        <ol aria-label="Progress" className="mt-2 grid grid-cols-4 gap-1.5">
          {STEPS.map((_, n) => (
            <li key={n} aria-current={n === i ? "step" : undefined} className={`h-0.5 transition-colors duration-(--duration-base) ${n <= i ? "bg-ink" : "bg-rule"}`}>
              <span className="sr-only">Step {n + 1}</span>
            </li>
          ))}
        </ol>

        <div key={i} data-dir={dir} className="welcome-slide grid flex-1 grid-cols-1 content-center gap-8 py-8 lg:grid-cols-12 lg:items-center lg:gap-10">
          <div className="flex flex-col gap-5 lg:col-span-7">
            <span className="micro tabular">
              {String(i + 1).padStart(2, "0")} — {String(STEPS.length).padStart(2, "0")}
            </span>
            <h1
              ref={head}
              tabIndex={-1}
              className="font-display text-[2.75rem] leading-[0.98] font-semibold tracking-[-0.04em] outline-none sm:text-[3.5rem] lg:text-[5.5rem]"
            >
              {step.title}
            </h1>
            <p className="max-w-lg text-[1.0625rem] leading-relaxed text-ink-2">{step.body}</p>
          </div>

          <div className="lg:col-span-5">
            {i < last ? (
              <div className="max-w-md">
                <Picture step={i} />
              </div>
            ) : (
              <form
                className="flex max-w-md flex-col gap-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void finish();
                }}
              >
                <label className="flex flex-col gap-2">
                  <span className="micro">Your name</span>
                  <input className={field} value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} placeholder="How you sign off" />
                </label>
                <fieldset className="flex flex-col gap-2">
                  <legend className="micro pb-2">Default language</legend>
                  <div className="flex">
                    {(["en", "fi"] as const).map((l) => (
                      <label
                        key={l}
                        className={`flex h-11 min-w-24 cursor-pointer items-center justify-center border px-4 font-semibold transition-colors duration-(--duration-quick) first:border-r-0 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${
                          lang === l ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:text-ink"
                        }`}
                      >
                        <input type="radio" name="lang" value={l} checked={lang === l} onChange={() => setLang(l)} className="sr-only" />
                        {l === "en" ? "English" : "Suomi"}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label className="flex flex-col gap-2">
                  <span className="micro">What you sell, in one line</span>
                  <input
                    className={field}
                    value={sells}
                    maxLength={240}
                    onChange={(e) => setSells(e.target.value)}
                    placeholder="For example: payroll software for recruitment agencies"
                  />
                  <span className="text-small text-ink-3">Drafts and briefs use your words, not a guess.</span>
                </label>
                {presets.length > 0 && (
                  <fieldset className="flex flex-col gap-1">
                    <legend className="micro pb-2">Business drivers: the reasons to write now</legend>
                    {presets.map((p) => (
                      <label key={p.key} className="flex min-h-11 cursor-pointer items-start gap-3 border-t border-rule py-2.5">
                        <input
                          type="checkbox"
                          checked={!!wanted[p.key]}
                          onChange={(e) => setWanted({ ...wanted, [p.key]: e.target.checked })}
                          className="mt-1 size-4 shrink-0 accent-ink"
                        />
                        <span className="flex flex-col gap-0.5">
                          <span className="font-semibold">{p.name}</span>
                          <span className="text-small text-ink-3">{p.description}</span>
                        </span>
                      </label>
                    ))}
                    <span className="border-t border-rule pt-2.5 text-small text-ink-3">Add your own, such as funding rounds or new leaders, in Settings.</span>
                  </fieldset>
                )}
                <label className="flex flex-col gap-2">
                  <span className="micro">Messages per week you aim for</span>
                  <input className={`${field} w-28 tabular`} inputMode="numeric" value={weekly} onChange={(e) => setWeekly(e.target.value.replace(/\D/g, "").slice(0, 3))} />
                </label>
                <p role="alert" className="min-h-5 text-small font-medium text-signal">
                  {error}
                </p>
                <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
                  Save
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-rule bg-paper pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-[85rem] items-center justify-between gap-3 px-5 pt-3 sm:px-8 lg:px-10">
          <Button variant="quiet" onClick={() => go(i - 1)} className={i === 0 ? "invisible" : ""} aria-hidden={i === 0} tabIndex={i === 0 ? -1 : 0}>
            Back
          </Button>
          <p role="status" aria-live="polite" className="sr-only">
            Step {i + 1} of {STEPS.length}
          </p>
          {i < last ? (
            <Button variant="primary" onClick={() => go(i + 1)} className="min-w-36">
              Continue
            </Button>
          ) : (
            <Button variant="primary" onClick={finish} disabled={busy} className="min-w-36">
              {busy ? "Saving…" : replay ? "Save" : "Open Today"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
