import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Factory,
  Users,
  Folder,
  Store,
  Gavel,
  FileText,
  Bell,
  Settings,
  Package,
  ChevronRight,
  LogOut,
  X,
} from "lucide-react";
import { sidebarMenus } from "./SidebarConfig";
import { useAuth } from "../../core/hooks/useAuth";
import RoutePath from "../../core/constants/routes.constant";

const getMenuIcon = (menu) => {
  const label = menu.label?.toLowerCase() || "";
  if (label.includes("dashboard")) return LayoutDashboard;
  if (label.includes("industr")) return Factory;
  if (label.includes("dealer") && !label.includes("marketplace")) return Users;
  if (label.includes("buyer")) return Users;
  if (label.includes("categor")) return Folder;
  if (label.includes("marketplace")) return Store;
  if (label.includes("auction")) return Gavel;
  if (label.includes("tender")) return FileText;
  if (label.includes("report")) return FileText;
  if (label.includes("notification")) return Bell;
  if (label.includes("setting")) return Settings;
  if (label.includes("scrap")) return Package;
  return menu.icon || Package;
};

const Sidebar = () => {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const { user, logoutUser } = useAuth();
  const navigate = useNavigate();

  const role = user?.role;
  const menus = sidebarMenus[role] || [];

  const handleLogout = () => {
    logoutUser();
    navigate(RoutePath.LOGIN, { replace: true });
  };

  return (
    <aside
      className={`min-h-screen bg-slate-900 text-white transition-all duration-300 pt-[72px] z-30 flex flex-col justify-between ${
        isCollapsed ? "w-20" : "w-72"
      }`}
    >
      <div>
        {/* Top Header: Arrow when collapsed, Cross (X) when expanded */}
        <div
          className={`h-16 flex items-center border-b border-slate-700 px-4 ${
            isCollapsed ? "justify-center" : "justify-between"
          }`}
        >
          {!isCollapsed ? (
            <>
              <h1 className="text-xl font-bold tracking-tight">
                Smart Scrap
              </h1>

              {/* Cross (X) button to close/collapse */}
              <button
                type="button"
                onClick={() => setIsCollapsed(true)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                title="Close sidebar"
                aria-label="Close sidebar"
              >
                <X size={20} />
              </button>
            </>
          ) : (
            /* Arrow button to open/expand when collapsed */
            <button
              type="button"
              onClick={() => setIsCollapsed(false)}
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Open sidebar"
              aria-label="Open sidebar"
            >
              <ChevronRight size={22} />
            </button>
          )}
        </div>

        {/* Navigation List */}
        <nav className="p-4 space-y-1">
          {menus.map((menu) => {
            const IconComponent = getMenuIcon(menu);
            return (
              <div key={menu.path} className="relative group">
                <NavLink
                  to={menu.path}
                  className={({ isActive }) =>
                    `flex items-center gap-3 p-3 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-green-600 text-white"
                        : "text-slate-300 hover:text-white hover:bg-slate-800"
                    } ${isCollapsed ? "justify-center px-2" : ""}`
                  }
                >
                  <IconComponent size={20} className="shrink-0" />
                  {!isCollapsed && <span>{menu.label}</span>}
                </NavLink>

                {/* Floating Tooltip in collapsed mode */}
                {isCollapsed && (
                  <div className="absolute left-full top-1/2 -translate-y-1/2 ml-3 px-2.5 py-1 bg-slate-800 text-white text-xs font-semibold rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                    {menu.label}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Logout Action */}
      <div className="p-4 border-t border-slate-700">
        <div className="relative group">
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full flex items-center gap-3 p-3 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer ${
              isCollapsed ? "justify-center px-2" : ""
            }`}
          >
            <LogOut size={20} className="shrink-0" />
            {!isCollapsed && <span>Logout</span>}
          </button>

          {isCollapsed && (
            <div className="absolute left-full top-1/2 -translate-y-1/2 ml-3 px-2.5 py-1 bg-slate-800 text-white text-xs font-semibold rounded-md shadow-lg whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
              Logout
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
