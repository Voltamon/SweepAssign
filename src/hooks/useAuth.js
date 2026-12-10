import { useCallback, useEffect, useState } from "react";
import { subscribeUnauthorized } from "../services/apiClient.js";
import {
  changeOwnPassword,
  fetchCurrentUser,
  loginUser,
  logoutUser,
  updateOwnProfile,
} from "../services/authService.js";

export function useAuth() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [apiAvailable, setApiAvailable] = useState(true);
  const [authError, setAuthError] = useState(null);

  const refreshMe = useCallback(async () => {
    setChecking(true);
    try {
      const me = await fetchCurrentUser();
      setUser(me);
      setApiAvailable(true);
      setAuthError(null);
    } catch (err) {
      setUser(null);
      setApiAvailable(false);
      setAuthError(err.message);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  useEffect(() => {
    return subscribeUnauthorized(() => {
      setUser(null);
    });
  }, []);

  const login = useCallback(async (username, password) => {
    setAuthError(null);
    const signedIn = await loginUser(username, password);
    setApiAvailable(true);
    setUser(signedIn);
    return signedIn;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } catch {
    } finally {
      setUser(null);
    }
  }, []);

  const updatePassword = useCallback(async (currentPassword, newPassword) => {
    await changeOwnPassword(currentPassword, newPassword);
  }, []);

  const updateProfile = useCallback(async ({ contactNo, avatarUrl }) => {
    const updatedUser = await updateOwnProfile({ contactNo, avatarUrl });
    setUser(updatedUser);
    return updatedUser;
  }, []);

  return {
    user,
    checking,
    apiAvailable,
    authError,
    login,
    logout,
    updatePassword,
    updateProfile,
    refreshMe,
  };
}
