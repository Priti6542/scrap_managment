import { create } from "zustand";

import {
  getToken,
  getStoredUser,
  setStoredUser,
  setToken,
  clearSession,
} from "../core/services/storage.service";

export function isJwtExpired(token) {
  if (!token || typeof token !== "string") return true;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return true;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64));
    if (!payload?.exp) return false;
    return Date.now() / 1000 >= payload.exp;
  } catch {
    return true;
  }
}

function getInitialAuthState() {
  const token = getToken();
  const user = getStoredUser();

  if (!token || !user || !user.role || isJwtExpired(token)) {
    clearSession();
    return { user: null, token: null };
  }

  return { user, token };
}

const initialState = getInitialAuthState();

export const useAuthStore = create((set) => ({
  user: initialState.user,
  token: initialState.token,

  login: ({ user, token }) => {
    if (!user || !token || isJwtExpired(token)) {
      clearSession();
      set({ user: null, token: null });
      return;
    }

    setToken(token);
    setStoredUser(user);

    set({
      user,
      token,
    });
  },

  logout: () => {
    clearSession();

    set({
      user: null,
      token: null,
    });
  },
}));
