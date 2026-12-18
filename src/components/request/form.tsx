"use client";

import { useState } from "react";

const PRIORITIES = ["Low", "Normal", "High"] as const;
type Priority = (typeof PRIORITIES)[number];

const field = "h-11 w-full border border-line bg-paper px-3 text-[1rem] text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none";

/** Letterhead form. Posts to /api/requests/[token]. */
export function RequestForm({ token, name, owner }: { token: string; name: string; owner: string }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [priority, setPriority] = useState<Priority>("Normal");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const due = String(f.get("dueDate") ?? "");
    setState("sending");
    setError(null);
    try {
      const res = await fetch(`/api/requests/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          accountName: String(f.get("account") ?? "").trim() || undefined,
          what: String(f.get("what") ?? "").trim(),
          dueDate: due ? new Date(`${due}T12:00:00Z`).toISOString() : undefined,
          context: `Priority: ${priority}`,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Something went wrong");
      }
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div role="status" className="flex w-full max-w-md flex-col gap-5">
        <span aria-hidden className="h-0.5 w-10 bg-signal" />
        <h2 className="font-display text-[2.5rem] leading-none font-semibold tracking-[-0.035em]">Thank you, {name}.</h2>
        <p className="text-[1rem] text-ink-2">{owner} has your request and will pick it up from the list.</p>
        <button
          type="button"
          onClick={() => setState("idle")}
          className="inline-flex h-11 w-fit items-center border border-ink px-4 font-semibold hover:bg-ink hover:text-paper"
        >
          Send another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-md flex-col gap-6" aria-busy={state === "sending"}>
      <label className="flex flex-col gap-2">
        <span className="micro">Account</span>
        <input name="account" type="text" maxLength={300} placeholder="Company name" autoComplete="off" className={field} />
      </label>
      <label className="flex flex-col gap-2">
        <span className="micro">What do you need</span>
        <textarea
          name="what"
          required
          maxLength={500}
          rows={4}
          placeholder="A call with their finance lead, a price check, an intro"
          className={`${field} h-auto py-2.5`}
        />
      </label>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <label className="flex flex-col gap-2">
          <span className="micro">Needed by</span>
          <input name="dueDate" type="date" className={field} />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="micro mb-2">Priority</legend>
          <div className="grid grid-cols-3">
            {PRIORITIES.map((p) => (
              <label
                key={p}
                className={`flex h-11 cursor-pointer items-center justify-center border text-body font-medium transition-colors duration-(--duration-quick) -ml-px first:ml-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${
                  priority === p ? "z-10 border-ink bg-ink text-paper" : "border-line text-ink-2 hover:border-ink"
                }`}
              >
                <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} className="sr-only" />
                {p}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {error && (
        <p role="alert" className="text-body font-semibold text-signal">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={state === "sending"}
        className="inline-flex h-12 items-center justify-center bg-ink px-6 text-[1rem] font-semibold text-paper transition-[transform,background-color] duration-(--duration-quick) hover:bg-ink-2 active:scale-[0.98] disabled:opacity-50 sm:w-fit"
      >
        {state === "sending" ? "Sending" : "Send request"}
      </button>
    </form>
  );
}
