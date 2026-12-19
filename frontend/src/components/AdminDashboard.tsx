import React, { useCallback, useEffect, useState } from "react";
import { apiClient, getErrorMessage } from "../api/client";
import type {
  InterviewSlot,
  NotificationLogItem,
  OutboxEvent,
  WaitlistEntry,
} from "../types/api";

function defaultDateTimeLocal(hoursFromNow: number): string {
  const dt = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  dt.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export const AdminDashboard: React.FC = () => {
  const [slots, setSlots] = useState<InterviewSlot[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [outbox, setOutbox] = useState<OutboxEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationLogItem[]>([]);

  const [interviewerName, setInterviewerName] = useState("Priya Nair");
  const [interviewerEmail, setInterviewerEmail] = useState("priya.nair@company.demo");
  const [title, setTitle] = useState("Backend Engineering Interview");
  const [startTime, setStartTime] = useState(() => defaultDateTimeLocal(26));
  const [endTime, setEndTime] = useState(() => defaultDateTimeLocal(27));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    try {
      const [slotsRes, outboxRes, notifRes] = await Promise.all([
        apiClient.get<{ slots: InterviewSlot[] }>("/slots/admin"),
        apiClient.get<{ events: OutboxEvent[] }>("/admin/outbox"),
        apiClient.get<{ notifications: NotificationLogItem[] }>("/admin/notifications"),
      ]);
      setSlots(slotsRes.data.slots);
      setOutbox(outboxRes.data.events);
      setNotifications(notifRes.data.notifications);

      try {
        const wlRes = await apiClient.get<{ entries: WaitlistEntry[] }>("/waitlist");
        setWaitlist(wlRes.data.entries);
      } catch {
        setWaitlist([]);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);

    try {
      await apiClient.post("/slots", {
        interviewerName,
        interviewerEmail,
        title,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
      });
      setSuccess("Interview slot created!");
      await loadAdminData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSlot = async (slotId: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.patch(`/slots/${slotId}/cancel`);
      setSuccess("Interview slot cancelled.");
      await loadAdminData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleProcessOutbox = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.post("/admin/outbox/process");
      setSuccess("Triggered pending outbox processing.");
      await loadAdminData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}
      {success && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm">
          {success}
        </div>
      )}

      {/* Create Slot */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Create Interview Slot</h2>
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="text-xs px-3 py-1 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
          >
            Refresh All
          </button>
        </div>

        <form onSubmit={handleCreateSlot} className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Interviewer Name
            </label>
            <input
              type="text"
              required
              value={interviewerName}
              onChange={(e) => setInterviewerName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Interviewer Email
            </label>
            <input
              type="email"
              required
              value={interviewerEmail}
              onChange={(e) => setInterviewerEmail(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Start Time</label>
            <input
              type="datetime-local"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">End Time</label>
            <input
              type="datetime-local"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-50 cursor-pointer"
            >
              Create Slot
            </button>
          </div>
        </form>
      </section>

      {/* All Slots */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">All Interview Slots ({slots.length})</h2>
        <div className="divide-y divide-slate-200 text-sm">
          {slots.map((slot) => {
            const active = slot.bookings?.[0];
            return (
              <div key={slot.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    {slot.title}{" "}
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 ml-1">
                      {slot.status}
                    </span>
                  </p>
                  <p className="text-slate-600">
                    {slot.interviewerName} ({slot.interviewerEmail}) •{" "}
                    {new Date(slot.startTime).toLocaleString()} –{" "}
                    {new Date(slot.endTime).toLocaleTimeString()}
                  </p>
                  {active && (
                    <p className="text-xs text-emerald-700 mt-0.5">
                      Booked by {active.candidate.name} ({active.candidate.email}) [{active.source}]
                    </p>
                  )}
                </div>
                {slot.status !== "CANCELLED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancelSlot(slot.id)}
                    className="text-xs px-3 py-1.5 rounded border border-red-300 text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Cancel Slot
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Waitlist & Outbox */}
      <div className="grid gap-6 md:grid-cols-2">
        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Waitlist Queue</h2>
          {waitlist.length === 0 ? (
            <p className="text-sm text-slate-500">No waitlist entries (or waitlist service offline).</p>
          ) : (
            <div className="divide-y divide-slate-200 text-sm">
              {waitlist.map((entry) => (
                <div key={entry.id} className="py-2 flex justify-between gap-2">
                  <div>
                    <p className="font-medium">{entry.candidateName ?? entry.candidateId}</p>
                    <p className="text-xs text-slate-500">{entry.candidateEmail}</p>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-100 h-fit">
                    {entry.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900">Outbox Events</h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleProcessOutbox()}
              className="text-xs px-2.5 py-1 rounded bg-slate-900 text-white cursor-pointer"
            >
              Process Pending
            </button>
          </div>
          {outbox.length === 0 ? (
            <p className="text-sm text-slate-500">No outbox events recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {outbox.map((ev) => (
                <div key={ev.id} className="py-2 space-y-0.5">
                  <div className="flex justify-between font-medium">
                    <span>{ev.eventType}</span>
                    <span>{ev.status} (attempts: {ev.attempts})</span>
                  </div>
                  <p className="text-slate-500">Slot: {ev.aggregateId}</p>
                  {ev.lastError && <p className="text-red-600">{ev.lastError}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Notification Logs */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Logged Notifications (Password Reset &amp; Waitlist Messages)
        </h2>
        {notifications.length === 0 ? (
          <p className="text-sm text-slate-500">No notifications logged yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 text-xs">
            {notifications.map((n) => (
              <div key={n.id} className="py-2 space-y-0.5">
                <div className="flex justify-between font-medium text-slate-800">
                  <span>
                    [{n.channel}] {n.subject} → {n.recipientEmail}
                  </span>
                  <span className="text-slate-400">{new Date(n.createdAt).toLocaleString()}</span>
                </div>
                <p className="text-slate-600 break-all">{n.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
