export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "Interview Scheduling System API",
    version: "1.0.0",
    description:
      "Concurrency-safe interview slot booking API with JWT authentication, PostgreSQL row-level locking, exclusion constraints, transactional outbox, and Python FastAPI waitlist integration.",
  },
  servers: [
    {
      url: "http://localhost:5000",
      description: "Local development server",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
      },
    },
  },
  tags: [
    { name: "Health" },
    { name: "Auth" },
    { name: "Slots" },
    { name: "Bookings" },
    { name: "Waitlist" },
    { name: "Admin" },
  ],
  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Health check",
        responses: { "200": { description: "Service is healthy" } },
      },
    },
    "/api/auth/signup": {
      post: {
        tags: ["Auth"],
        summary: "Candidate public sign-up (always assigns CANDIDATE role)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "email", "password"],
                properties: {
                  name: { type: "string", example: "Aarav Sharma" },
                  email: { type: "string", format: "email", example: "aarav@example.com" },
                  password: { type: "string", minLength: 8, example: "CandidatePass123!" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Account created with accessToken & refreshToken" },
          "409": { description: "Email already exists" },
        },
      },
    },
    "/api/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Login with email and password (rate-limited)",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: {
                  email: { type: "string", format: "email" },
                  password: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Authenticated" },
          "401": { description: "Invalid credentials" },
          "429": { description: "Too many login attempts" },
        },
      },
    },
    "/api/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Rotate refresh token and get new access token",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["refreshToken"],
                properties: { refreshToken: { type: "string" } },
              },
            },
          },
        },
        responses: {
          "200": { description: "Rotated tokens issued" },
          "401": { description: "Invalid, expired, or reused refresh token" },
        },
      },
    },
    "/api/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Logout and revoke refresh token family",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["refreshToken"],
                properties: { refreshToken: { type: "string" } },
              },
            },
          },
        },
        responses: { "200": { description: "Logged out" } },
      },
    },
    "/api/auth/forgot-password": {
      post: {
        tags: ["Auth"],
        summary: "Generate single-use 1h password reset token and write to notification log",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email"],
                properties: { email: { type: "string", format: "email" } },
              },
            },
          },
        },
        responses: { "200": { description: "Reset logged if account exists" } },
      },
    },
    "/api/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Reset password using logged single-use token",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "newPassword"],
                properties: {
                  token: { type: "string" },
                  newPassword: { type: "string", minLength: 8 },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Password reset" },
          "400": { description: "Invalid, expired, or used token" },
        },
      },
    },
    "/api/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Get current authenticated user",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Current user" } },
      },
    },
    "/api/slots": {
      get: {
        tags: ["Slots"],
        summary: "List available future slots (or all slots when admin passes includeAll=true)",
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: "includeAll",
            in: "query",
            schema: { type: "boolean" },
          },
        ],
        responses: { "200": { description: "Slots list" } },
      },
      post: {
        tags: ["Slots"],
        summary: "Admin creates a non-overlapping future interview slot",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["interviewerName", "interviewerEmail", "startTime", "endTime"],
                properties: {
                  interviewerName: { type: "string", example: "Priya Nair" },
                  interviewerEmail: { type: "string", format: "email", example: "priya@company.test" },
                  title: { type: "string", example: "Backend System Design" },
                  startTime: { type: "string", format: "date-time" },
                  endTime: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Slot created" },
          "400": { description: "Past slot or invalid range" },
          "403": { description: "Admin role required" },
          "409": { description: "Overlapping slot for interviewer" },
        },
      },
    },
    "/api/slots/{id}/cancel": {
      patch: {
        tags: ["Slots"],
        summary: "Admin cancels an interview slot",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: { "200": { description: "Slot cancelled" } },
      },
    },
    "/api/bookings": {
      get: {
        tags: ["Bookings"],
        summary: "Admin lists all bookings",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "All bookings" } },
      },
      post: {
        tags: ["Bookings"],
        summary: "Candidate books an available slot (SELECT FOR UPDATE + unique constraints)",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["slotId"],
                properties: {
                  slotId: { type: "string", format: "uuid" },
                  notes: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Booking created" },
          "409": { description: "Slot unavailable or candidate already has an active booking" },
        },
      },
    },
    "/api/bookings/me": {
      get: {
        tags: ["Bookings"],
        summary: "Get current user's bookings",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Candidate bookings" } },
      },
    },
    "/api/bookings/{id}": {
      get: {
        tags: ["Bookings"],
        summary: "Get booking by ID (owner or admin only)",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "200": { description: "Booking details" },
          "403": { description: "Forbidden for other candidates" },
          "404": { description: "Booking not found" },
        },
      },
    },
    "/api/bookings/{id}/reschedule": {
      post: {
        tags: ["Bookings"],
        summary: "Reschedule own active booking to another free slot (releases old slot via outbox)",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["newSlotId"],
                properties: {
                  newSlotId: { type: "string", format: "uuid" },
                  notes: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Booking rescheduled" },
          "403": { description: "Forbidden" },
          "409": { description: "Target slot unavailable" },
        },
      },
    },
    "/api/bookings/{id}/cancel": {
      post: {
        tags: ["Bookings"],
        summary: "Cancel own booking and publish SLOT_FREED outbox event for waitlist",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          "200": { description: "Booking cancelled & outbox event created" },
          "403": { description: "Forbidden" },
        },
      },
    },
    "/api/waitlist/join": {
      post: {
        tags: ["Waitlist"],
        summary: "Candidate joins FIFO waitlist when no slots are available",
        security: [{ bearerAuth: [] }],
        responses: {
          "201": { description: "Joined waitlist" },
          "409": { description: "Free slots exist, active booking exists, or already waitlisted" },
        },
      },
    },
    "/api/waitlist/leave": {
      delete: {
        tags: ["Waitlist"],
        summary: "Candidate leaves FIFO waitlist",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Removed from waitlist" } },
      },
    },
    "/api/waitlist/me": {
      get: {
        tags: ["Waitlist"],
        summary: "View candidate waitlist status and FIFO position",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Waitlist status" } },
      },
    },
    "/api/waitlist": {
      get: {
        tags: ["Waitlist"],
        summary: "Admin lists waitlist queue",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Waitlist entries" } },
      },
    },
    "/api/admin/outbox": {
      get: {
        tags: ["Admin"],
        summary: "Admin inspects PostgreSQL outbox events",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Outbox events" } },
      },
    },
    "/api/admin/notifications": {
      get: {
        tags: ["Admin"],
        summary: "Admin views logged password reset and waitlist notification messages",
        security: [{ bearerAuth: [] }],
        responses: { "200": { description: "Notification logs" } },
      },
    },
  },
};
