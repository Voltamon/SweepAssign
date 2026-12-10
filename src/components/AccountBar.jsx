import { Logout01Icon, UserCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { UserAvatar } from "./UserAvatar.jsx";

export function AccountBar({ user, onOpenSettings, onLogout }) {
  if (!user) return null;

  const badge =
    user.role === "supervisor"
      ? "Supervisor"
      : `${user.worker_code || user.username} · Block ${user.block_code || ""}`;

  return (
    <div className="account-bar" aria-label="Account details">
      <div className="account-main">
        <UserAvatar
          name={user.display_name}
          photoUrl={user.avatar_url || user.photo_url}
          size="sm"
        />
        <div className="account-info">
          <strong className="account-name">{user.display_name}</strong>
          <span className="account-meta">
            <span className="account-username">@{user.username}</span>
            <span className="account-role">{badge}</span>
          </span>
        </div>
      </div>
      <div className="account-actions">
        <button
          type="button"
          className="account-icon-btn"
          aria-label="Profile"
          title="Profile"
          onClick={onOpenSettings}
        >
          <HugeiconsIcon
            icon={UserCircleIcon}
            size={16}
            color="currentColor"
            strokeWidth={1.75}
          />
        </button>
        <button
          type="button"
          className="account-icon-btn is-danger"
          aria-label="Sign out"
          title="Sign out"
          onClick={onLogout}
        >
          <HugeiconsIcon
            icon={Logout01Icon}
            size={16}
            color="currentColor"
            strokeWidth={1.75}
          />
        </button>
      </div>
    </div>
  );
}
