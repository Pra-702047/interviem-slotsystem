export type UserRole = "ADMIN" | "CANDIDATE";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

export type SlotStatus = "AVAILABLE" | "BOOKED" | "CANCELLED";

export interface InterviewSlot {
  id: string;
  interviewerName: string;
  interviewerEmail: string;
  title: string;
  startTime: string;
  endTime: string;
  status: SlotStatus;
  bookings?: Array<{
    id: string;
    status: string;
    source: string;
    candidate: { id: string; name: string; email: string };
  }>;
}

export interface Booking {
  id: string;
  slotId: string;
  candidateId: string;
  status: "ACTIVE" | "CANCELLED" | "RESCHEDULED";
  source: "DIRECT" | "WAITLIST";
  notes?: string | null;
  createdAt: string;
  cancelledAt?: string | null;
  slot: InterviewSlot;
}

export interface WaitlistEntry {
  id: string;
  candidateId: string;
  candidateName?: string;
  candidateEmail?: string;
  status: "WAITING" | "ASSIGNED" | "CANCELLED";
  position?: number | null;
  assignedSlotId?: string | null;
  assignedBookingId?: string | null;
  assignedAt?: string | null;
  createdAt: string;
}

export interface OutboxEvent {
  id: string;
  eventType: string;
  aggregateId: string;
  status: "PENDING" | "PROCESSING" | "PROCESSED" | "FAILED";
  attempts: number;
  lastError?: string | null;
  processedAt?: string | null;
  createdAt: string;
}

export interface NotificationLogItem {
  id: string;
  channel: string;
  recipientEmail: string;
  subject: string;
  message: string;
  createdAt: string;
}
