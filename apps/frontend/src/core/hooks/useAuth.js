import { useAuthStore, isJwtExpired } from "../../store/authStore";
import { getToken } from "../services/storage.service";

export const useAuth = () => {
  const user = useAuthStore((state) => state.user);
  const storeToken = useAuthStore((state) => state.token);
  const login = useAuthStore((state) => state.login);
  const logout = useAuthStore((state) => state.logout);

  const activeToken = storeToken || getToken();

  const isAuthenticated = Boolean(
    user &&
    user.role &&
    activeToken &&
    !isJwtExpired(activeToken)
  );

  return {
    user,
    token: activeToken,
    isAuthenticated,
    login,
    logout,
  };
};