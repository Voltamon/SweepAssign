import { apiRequest } from "./apiClient.js";

export async function fetchCurrentUser() {
  const data = await apiRequest("/api/auth/me", { suppressUnauthorizedEvent: true });
  return data.user || null;
}

export async function loginUser(username, password) {
  const data = await apiRequest("/api/auth/login", {
    method: "POST",
    suppressUnauthorizedEvent: true,
    body: JSON.stringify({ username, password }),
  });
  return data.user;
}

export async function logoutUser() {
  await apiRequest("/api/auth/logout", {
    method: "POST",
    suppressUnauthorizedEvent: true,
  });
}

export async function changeOwnPassword(currentPassword, newPassword) {
  await apiRequest("/api/auth/password", {
    method: "PATCH",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function updateOwnProfile({ contactNo, avatarUrl } = {}) {
  const payload = {};
  if (contactNo !== undefined) payload.contactNo = contactNo;
  if (avatarUrl !== undefined) payload.avatarUrl = avatarUrl;
  const data = await apiRequest("/api/auth/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return data.user;
}

export async function fetchWorkerAccounts(blockCode = null) {
  const qs = blockCode ? `?block=${encodeURIComponent(blockCode)}` : "";
  const data = await apiRequest(`/api/accounts/workers${qs}`);
  return data.accounts || [];
}

export function getGoogleLoginUrl({ redirectPath = "/", expectedUsername = null } = {}) {
  const params = new URLSearchParams({ redirect: redirectPath || "/" });
  if (expectedUsername) {
    params.set("expected", expectedUsername);
  }
  return `/api/auth/google/start?${params.toString()}`;
}

export async function updateWorkerAccount(userId, { isActive, password, email } = {}) {
  const payload = {};
  if (isActive !== undefined) payload.isActive = isActive;
  if (password !== undefined) payload.password = password;
  if (email !== undefined) payload.email = email;
  const data = await apiRequest(`/api/accounts/workers/${userId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return data.account;
}
