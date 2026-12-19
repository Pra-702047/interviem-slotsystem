import React, { useCallback, useEffect, useState } from "react";
import { apiClient, getErrorMessage } from "../api/client";
import type { Booking, InterviewSlot, WaitlistEntry } from "../types/api";

export const CandidateDashboard: React.FC = () => {
  const [slots, setSlots] = useState<InterviewSlot[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [waitlist, setWaitlist] = useState<{ entry: WaitlistEntry | null; totalWaiting: number }>({
    entry: null,
    totalWaiting: 0,
  });
  const [waitlistUnavailable, setWaitlistUnavailable] = useState(false);
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [slotsRes, bookingsRes] = await Promise.all([
        apiClient.get<{ slots: InterviewSlot[] }>("/slots"),
        apiClient.get<{ bookings: Booking[] }>("/bookings/me"),
      ]);
      setSlots(slotsRes.data.slots);
      setBookings(bookingsRes.data.bookings);

      try {
        const wlRes = await apiClient.get<{ entry: WaitlistEntry | null; totalWaiting: number }>(
          "/waitlist/me"
        );
        setWaitlist(wlRes.data);
        setWaitlistUnavailable(false);
      } catch {
        setWaitlistUnavailable(true);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeBooking = bookings.find((b) => b.status === "ACTIVE") ?? null;

  const handleBook = async (slotId: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.post("/bookings", { slotId });
      setSuccess("Interview slot booked successfully!");
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.post(`/bookings/${bookingId}/cancel`);
      setSuccess("Booking cancelled. If someone is waitlisted, the outbox worker will assign this slot.");
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async (bookingId: string) => {
    if (!rescheduleTargetId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.post(`/bookings/${bookingId}/reschedule`, {
        newSlotId: rescheduleTargetId,
      });
      setRescheduleTargetId("");
      setSuccess("Interview rescheduled successfully!");
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinWaitlist = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.post("/waitlist/join");
      setSuccess("Added to the FIFO waitlist!");
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLeaveWaitlist = async () => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await apiClient.delete("/waitlist/leave");
      setSuccess("Removed from waitlist.");
      await loadData();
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

      {/* Active Booking */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">My Active Booking</h2>
          <button
            type="button"
            onClick={() => void loadData()}
            className="text-xs px-3 py-1 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
          >
            Refresh
          </button>
        </div>

        {activeBooking ? (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">{activeBooking.slot.title}</p>
                <p className="text-sm text-slate-600">
                  Interviewer: {activeBooking.slot.interviewerName} ({activeBooking.slot.interviewerEmail})
                </p>
                <p className="text-sm text-slate-600">
                  {new Date(activeBooking.slot.startTime).toLocaleString()} –{" "}
                  {new Date(activeBooking.slot.endTime).toLocaleTimeString()}
                </p>
              </div>
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                {activeBooking.source}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200">
              {slots.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={rescheduleTargetId}
                    onChange={(e) => setRescheduleTargetId(e.target.value)}
                    className="text-sm border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="">Select new slot to reschedule...</option>
                    {slots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} — {new Date(s.startTime).toLocaleString()} ({s.interviewerName})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !rescheduleTargetId}
                    onClick={() => void handleReschedule(activeBooking.id)}
                    className="text-sm px-3 py-1.5 rounded-lg bg-slate-900 text-white disabled:opacity-50 cursor-pointer"
                  >
                    Reschedule
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelBooking(activeBooking.id)}
                className="text-sm px-3 py-1.5 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
              >
                Cancel Booking
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">You have no active interview booking.</p>
        )}
      </section>

      {/* Available Slots */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Available Interview Slots</h2>
        {slots.length === 0 ? (
          <p className="text-sm text-slate-500">
            All future slots are currently booked. You can join the FIFO waitlist below.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {slots.map((slot) => (
              <div
                key={slot.id}
                className="p-4 rounded-lg border border-slate-200 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-medium text-slate-900">{slot.title}</p>
                  <p className="text-sm text-slate-600">{slot.interviewerName}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {new Date(slot.startTime).toLocaleString()} –{" "}
                    {new Date(slot.endTime).toLocaleTimeString()}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || Boolean(activeBooking)}
                  onClick={() => void handleBook(slot.id)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-40 cursor-pointer shrink-0"
                >
                  {activeBooking ? "1 Active Max" : "Book Slot"}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Waitlist */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Waitlist (Python FastAPI Service)</h2>
        {waitlistUnavailable ? (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
            Python waitlist service (port 8000) is currently offline. Any cancellations still record a
            durable PostgreSQL outbox event and will be processed once the service restarts.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">
              Candidates currently waiting in queue:{" "}
              <span className="font-semibold text-slate-900">{waitlist.totalWaiting}</span>
            </p>
            {waitlist.entry?.status === "WAITING" ? (
              <div className="flex items-center justify-between bg-amber-50 border border-amber-200 px-4 py-3 rounded-lg">
                <p className="text-sm text-amber-900">
                  You are on the waitlist at{" "}
                  <span className="font-semibold">FIFO position #{waitlist.entry.position}</span>.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLeaveWaitlist()}
                  className="text-sm px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  Leave Waitlist
                </button>
              </div>
            ) : (
              <div>
                {waitlist.entry?.status === "ASSIGNED" && (
                  <p className="text-sm text-emerald-700 mb-2">
                    Your waitlist entry was automatically assigned to a cancelled slot!
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy || Boolean(activeBooking) || slots.length > 0}
                  onClick={() => void handleJoinWaitlist()}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-40 cursor-pointer"
                >
                  {slots.length > 0
                    ? "Join Waitlist (Only when all slots are full)"
                    : activeBooking
                    ? "Already Have Active Booking"
                    : "Join FIFO Waitlist"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Booking History */}
      {bookings.length > 0 && (
        <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Booking History</h2>
          <div className="divide-y divide-slate-200 text-sm">
            {bookings.map((b) => (
              <div key={b.id} className="py-2 flex items-center justify-between">
                <div>
                  <span className="font-medium">{b.slot.title}</span> —{" "}
                  <span className="text-slate-600">{new Date(b.slot.startTime).toLocaleString()}</span>
                </div>
                <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  {b.status} ({b.source})
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
