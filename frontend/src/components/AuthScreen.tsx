import React, { useState } from "react";
import { apiClient, getErrorMessage, setStoredTokens } from "../api/client";
import type { AuthResponse, User } from "../types/api";

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
}

type Mode = "login" | "signup" | "reset";

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === "login") {
        const res = await apiClient.post<AuthResponse>("/auth/login", { email, password });
        setStoredTokens({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken,
        });
        onAuthenticated(res.data.user);
      } else if (mode === "signup") {
        const res = await apiClient.post<AuthResponse>("/auth/signup", {
          name,
          email,
          password,
        });
        setStoredTokens({
          accessToken: res.data.accessToken,
          refreshToken: res.data.refreshToken,
        });
        onAuthenticated(res.data.user);
      } else if (resetToken.trim()) {
        const res = await apiClient.post<{ message: string }>("/auth/reset-password", {
          token: resetToken.trim(),
          newPassword,
        });
        setInfo(res.data.message);
        setMode("login");
      } else {
        const res = await apiClient.post<{ message: string }>("/auth/forgot-password", { email });
        setInfo(
          `${res.data.message} Check backend logs/notifications.log (or Admin Notification Logs) for the reset token.`
        );
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const fillDemo = (demoEmail: string, demoPass: string) => {
    setMode("login");
    setEmail(demoEmail);
    setPassword(demoPass);
    setError(null);
    setInfo(null);
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100">
      <div className="w-full max-w-md bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Interview Scheduling System</h1>
          <p className="text-sm text-slate-500 mt-1">
            Concurrency-safe interview slot booking &amp; waitlist portal
          </p>
        </div>

        <div className="flex gap-2 bg-slate-100 p-1 rounded-lg text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`flex-1 py-1.5 rounded-md ${
              mode === "login" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`flex-1 py-1.5 rounded-md ${
              mode === "signup" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Candidate Sign Up
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("reset");
              setError(null);
            }}
            className={`flex-1 py-1.5 rounded-md ${
              mode === "reset" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
            }`}
          >
            Reset
          </button>
        </div>

        {error && (
          <div className="text-sm bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-lg">
            {error}
          </div>
        )}
        {info && (
          <div className="text-sm bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-2 rounded-lg">
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === "signup" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          )}

          {(mode === "login" || mode === "signup" || !resetToken.trim()) && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
              <input
                type="email"
                required={mode !== "reset" || !resetToken.trim()}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="candidate@interview.demo"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          )}

          {(mode === "login" || mode === "signup") && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={mode === "signup" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          )}

          {mode === "reset" && (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Reset Token (leave empty to request new token)
                </label>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Paste logged reset token here..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              {resetToken.trim() && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    New Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
              )}
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            {loading
              ? "Please wait..."
              : mode === "login"
              ? "Sign In"
              : mode === "signup"
              ? "Create Candidate Account"
              : resetToken.trim()
              ? "Set New Password"
              : "Log Password Reset Token"}
          </button>
        </form>

        <div className="border-t border-slate-200 pt-4 space-y-2">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
            Seeded Demo Logins (after running npm run seed)
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fillDemo("admin@interview.demo", "AdminPass123!")}
              className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer"
            >
              Fill Admin
            </button>
            <button
              type="button"
              onClick={() => fillDemo("candidate1@interview.demo", "CandidatePass123!")}
              className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer"
            >
              Fill Candidate 1
            </button>
            <button
              type="button"
              onClick={() => fillDemo("candidate2@interview.demo", "CandidatePass123!")}
              className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer"
            >
              Fill Candidate 2
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
