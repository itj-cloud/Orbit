"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { dequeue, enqueue, outcomeFor, parseQueue, pendingStatus, type QueuedAction } from "@orbit/core";

/**
 * Sends field actions (On my way, Start, Finish, notes) and keeps the ones that couldn't be sent
 * on this phone until it is back online (FR-JOB-06). The saved list belongs to one signed-in person.
 */

type SubmitResult = { state: "sent" | "saved" | "refused"; message: string };
type Ctx = {
  queue: QueuedAction[];
  submit: (action: QueuedAction, version?: number) => Promise<SubmitResult>;
  statusOf: (jobId: string, current: string) => string;
  flush: () => Promise<void>;
};

const FieldSyncContext = createContext<Ctx | null>(null);

export function useFieldSync(): Ctx {
  const ctx = useContext(FieldSyncContext);
  if (!ctx) throw new Error("FieldSyncProvider is missing");
  return ctx;
}

export function newActionId(): string {
  return crypto.randomUUID();
}

async function send(action: QueuedAction, version?: number): Promise<{ status: number | null; message: string }> {
  try {
    const res = await fetch("/api/field", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, version }),
      redirect: "error",
      cache: "no-store",
    });
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    // A reply that isn't ours (a captive wi-fi page, say) counts as no signal.
    if (!body || typeof body.message !== "string") return { status: null, message: "" };
    return { status: res.status, message: body.message };
  } catch {
    return { status: null, message: "" };
  }
}

const CHANGED = "orbit-field-queue-changed";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function FieldSyncProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const key = `orbit-field-queue:${userId}`;
  const router = useRouter();
  const raw = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(key),
    () => null,
  );
  const queue = useMemo(() => parseQueue(raw), [raw]);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  const read = useCallback(() => parseQueue(window.localStorage.getItem(key)), [key]);
  const write = useCallback(
    (q: QueuedAction[]) => {
      window.localStorage.setItem(key, JSON.stringify(q));
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    let changed = false;
    const refused: string[] = [];
    try {
      // In order: a Start must reach the server before the Finish that follows it.
      for (const action of read()) {
        const { status, message } = await send(action);
        const outcome = outcomeFor(status);
        if (outcome === "retry") break;
        write(dequeue(read(), action.id));
        changed = true;
        if (outcome === "dropped") refused.push(message);
      }
    } finally {
      busy.current = false;
      setSending(false);
    }
    if (refused.length) {
      setNotice(
        `${refused.length === 1 ? "One saved update was" : `${refused.length} saved updates were`} not accepted: ${refused.join(" ")}`,
      );
    }
    if (changed) router.refresh();
  }, [read, write, router]);

  useEffect(() => {
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    const first = window.setTimeout(() => {
      if (navigator.onLine) void flush();
    }, 0);
    // Try again now and then, in case the phone says it is online but the signal is weak.
    const timer = window.setInterval(() => {
      if (navigator.onLine && parseQueue(window.localStorage.getItem(key)).length) void flush();
    }, 30_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [flush, read, key]);

  const submit = useCallback(
    async (action: QueuedAction, version?: number): Promise<SubmitResult> => {
      // If earlier updates are still waiting, this one waits behind them so they arrive in order.
      if (!read().length && navigator.onLine) {
        const { status, message } = await send(action, version);
        const outcome = outcomeFor(status);
        if (outcome === "done") {
          router.refresh();
          return { state: "sent", message: "Saved." };
        }
        if (outcome === "dropped") return { state: "refused", message };
      }
      try {
        write(enqueue(read(), action));
      } catch (e) {
        return { state: "refused", message: (e as Error).message };
      }
      return { state: "saved", message: "No signal. Saved on this phone and will be sent when you're back online." };
    },
    [read, write, router],
  );

  const statusOf = useCallback((jobId: string, current: string) => pendingStatus(queue, jobId, current), [queue]);
  const value = useMemo(() => ({ queue, submit, statusOf, flush }), [queue, submit, statusOf, flush]);

  return (
    <FieldSyncContext.Provider value={value}>
      {queue.length || notice ? (
        <div className="border-b border-line bg-amber-50 text-amber-900" data-testid="field-sync-banner">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 text-sm">
            {queue.length ? (
              <span>
                {queue.length === 1 ? "1 update is" : `${queue.length} updates are`} saved on this phone and waiting to
                send.
              </span>
            ) : null}
            {notice ? <span role="alert">{notice}</span> : null}
            <span className="ml-auto flex gap-2">
              {queue.length ? (
                <button
                  type="button"
                  onClick={() => void flush()}
                  disabled={sending}
                  className="min-h-10 rounded-lg border border-amber-300 px-3 font-semibold"
                >
                  {sending ? "Sending…" : "Send now"}
                </button>
              ) : null}
              {notice ? (
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="min-h-10 rounded-lg border border-amber-300 px-3 font-semibold"
                >
                  OK
                </button>
              ) : null}
            </span>
          </div>
        </div>
      ) : null}
      {children}
    </FieldSyncContext.Provider>
  );
}
