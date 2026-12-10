import { Download01Icon, Logout01Icon, UserCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { UserAvatar } from "./UserAvatar.jsx";

export function AccountBar({ user, pwaInstall = null, onOpenSettings, onLogout }) {
  if (!user) return null;

  const badge =
    user.role === "supervisor"
      ? "Supervisor"
      : `${user.worker_code || user.username} · Block ${user.block_code || ""}`;

  const showInstallBtn = Boolean(user.role === "worker" && pwaInstall?.canInstall);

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
        {showInstallBtn && (
          <button
            type="button"
            className="account-icon-btn is-install"
            aria-label="Install Worker App"
            title="Install Worker App"
            onClick={pwaInstall.promptInstall}
          >
            <HugeiconsIcon
              icon={Download01Icon}
              size={16}
              color="currentColor"
              strokeWidth={1.75}
            />
          </button>
        )}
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
