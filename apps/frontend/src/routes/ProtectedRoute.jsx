import { useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../core/hooks/useAuth';
import RoutePath, { ROLE_HOME_ROUTE } from '../core/constants/routes.constant';

const ProtectedRoute = ({ allowedRoles }) => {
  const { user, isAuthenticated, logoutUser } = useAuth();

  useEffect(() => {
    const syncSession = () => {
      if (!isAuthenticated) {
        logoutUser();
      }
    };

    window.addEventListener('pageshow', syncSession);
    window.addEventListener('storage', syncSession);
    return () => {
      window.removeEventListener('pageshow', syncSession);
      window.removeEventListener('storage', syncSession);
    };
  }, [isAuthenticated, logoutUser]);

  if (!isAuthenticated) {
    return <Navigate to={RoutePath.LOGIN} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    const fallbackRoute = ROLE_HOME_ROUTE[user?.role] || RoutePath.HOME;
    return <Navigate to={fallbackRoute} replace />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
