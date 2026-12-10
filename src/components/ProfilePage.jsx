import { Logout01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchWorkerAccounts, updateWorkerAccount } from "../services/authService.js";
import { compressProfileImage } from "../utils/imageUtils.js";
import GlideSelect from "./GlideSelect.jsx";
import { UserAvatar } from "./UserAvatar.jsx";

export function ProfilePage({
  user,
  blocks,
  onSaveProfile,
  onSavePassword,
  onBack,
  onLogout,
}) {
  const isSupervisor = user?.role === "supervisor";
  const fileInputRef = useRef(null);

  const [contactNo, setContactNo] = useState(user?.contact_no || "");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState(null);

  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwFeedback, setPwFeedback] = useState(null);

  const [accounts, setAccounts] = useState([]);
  const [blockFilter, setBlockFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [acctLoading, setAcctLoading] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [editingMode, setEditingMode] = useState(null);
  const [draftPassword, setDraftPassword] = useState("");
  const [draftEmail, setDraftEmail] = useState("");
  const [acctFeedback, setAcctFeedback] = useState(null);

  useEffect(() => {
    setContactNo(user?.contact_no || "");
  }, [user?.contact_no]);

  useEffect(() => {
    if (!isSupervisor) return undefined;
    let cancelled = false;
    setAcctLoading(true);
    setAcctFeedback(null);
    fetchWorkerAccounts()
      .then((rows) => {
        if (!cancelled) {
          setAccounts(rows);
          setAcctLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAcctFeedback({ type: "error", text: err.message });
          setAcctLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isSupervisor]);

  const blockOptions = useMemo(
    () => [
      { value: "ALL", label: "All blocks", tag: String(accounts.length || 64) },
      ...blocks.map((bf) => ({
        value: bf.properties.block,
        label: `Block ${bf.properties.block}`,
      })),
    ],
    [blocks, accounts.length]
  );

  const visibleAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (blockFilter !== "ALL" && acc.block_code !== blockFilter) return false;
      if (!q) return true;
      return (
        acc.username.toLowerCase().includes(q) ||
        acc.worker_name.toLowerCase().includes(q) ||
        acc.block_code.toLowerCase().includes(q)
      );
    });
  }, [accounts, blockFilter, search]);

  const activeCount = useMemo(
    () => accounts.filter((a) => a.is_active).length,
    [accounts]
  );

  const roleBadge = isSupervisor
    ? "Supervisor"
    : `${user?.worker_code || user?.username} · Block ${user?.block_code || ""}`;

  const handlePhotoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setProfileFeedback(null);
    setProfileSaving(true);
    try {
      const avatarUrl = await compressProfileImage(file);
      await onSaveProfile({ avatarUrl });
      setProfileFeedback({ type: "ok", text: "Profile photo updated." });
    } catch (err) {
      setProfileFeedback({ type: "error", text: err.message });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleRemovePhoto = async () => {
    setProfileFeedback(null);
    setProfileSaving(true);
    try {
      await onSaveProfile({ avatarUrl: "" });
      setProfileFeedback({ type: "ok", text: "Profile photo removed." });
    } catch (err) {
      setProfileFeedback({ type: "error", text: err.message });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileFeedback(null);
    setProfileSaving(true);
    try {
      await onSaveProfile({ contactNo });
      setProfileFeedback({ type: "ok", text: "Contact number saved." });
    } catch (err) {
      setProfileFeedback({ type: "error", text: err.message });
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword !== confirmPassword) {
      setPwFeedback({ type: "error", text: "New passwords do not match." });
      return;
    }
    setPwSaving(true);
    try {
      await onSavePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwOpen(false);
      setPwFeedback({ type: "ok", text: "Password updated." });
    } catch (err) {
      setPwFeedback({ type: "error", text: err.message });
    } finally {
      setPwSaving(false);
    }
  };

  const handleToggleActive = async (acc) => {
    setAcctFeedback(null);
    try {
      const updated = await updateWorkerAccount(acc.id, { isActive: !acc.is_active });
      setAccounts((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
    } catch (err) {
      setAcctFeedback({ type: "error", text: err.message });
    }
  };

  const handleResetPassword = async (userId) => {
    setAcctFeedback(null);
    try {
      const updated = await updateWorkerAccount(userId, { password: draftPassword });
      setAccounts((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setEditingUserId(null);
      setEditingMode(null);
      setDraftPassword("");
      setAcctFeedback({ type: "ok", text: `Updated password for ${updated.username}.` });
    } catch (err) {
      setAcctFeedback({ type: "error", text: err.message });
    }
  };

  const handleSaveWorkerEmail = async (userId) => {
    setAcctFeedback(null);
    try {
      const updated = await updateWorkerAccount(userId, { email: draftEmail.trim() });
      setAccounts((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setEditingUserId(null);
      setEditingMode(null);
      setDraftEmail("");
      setAcctFeedback({
        type: "ok",
        text: updated.email
          ? `Linked ${updated.email} to ${updated.username}.`
          : `Cleared Google email for ${updated.username}.`,
      });
    } catch (err) {
      setAcctFeedback({ type: "error", text: err.message });
    }
  };

  return (
    <aside className="sidebar settings-sidebar" aria-label="Profile">
      <div className="settings-sidebar-header">
        <div className="settings-header-left">
          <button type="button" className="mini-btn" onClick={onBack}>
            ← Back
          </button>
          <strong className="settings-heading">Profile</strong>
        </div>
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

      <section className="settings-card" aria-label="Profile details">
        <div className="profile-hero">
          <div className="profile-avatar-col">
            <button
              type="button"
              className="profile-avatar-trigger"
              title="Upload profile picture"
              disabled={profileSaving}
              onClick={() => fileInputRef.current?.click()}
            >
              <UserAvatar
                name={user?.display_name}
                photoUrl={user?.avatar_url || user?.photo_url}
                size="lg"
              />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handlePhotoChange}
            />
          </div>

          <div className="profile-identity">
            <strong className="profile-name">{user?.display_name}</strong>
            <span className="account-username">@{user?.username}</span>
            {user?.email && <span className="account-username">{user.email}</span>}
            <span className="profile-role-badge">{roleBadge}</span>
            <div className="profile-photo-actions">
              <button
                type="button"
                className="mini-btn"
                disabled={profileSaving}
                onClick={() => fileInputRef.current?.click()}
              >
                {user?.avatar_url ? "Change photo" : "Upload photo"}
              </button>
              {user?.avatar_url && (
                <button
                  type="button"
                  className="mini-btn"
                  disabled={profileSaving}
                  onClick={handleRemovePhoto}
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <form className="modal-form" onSubmit={handleProfileSubmit}>
          <div className="form-row">
            <label className="section-label" htmlFor="profile-contact">
              Contact number
            </label>
            <input
              id="profile-contact"
              type="tel"
              className="text-input"
              placeholder="e.g. +91 98765 43210"
              value={contactNo}
              onChange={(e) => setContactNo(e.target.value)}
            />
          </div>

          {profileFeedback && (
            <p className={profileFeedback.type === "error" ? "error-banner" : "ok-banner"}>
              {profileFeedback.text}
            </p>
          )}

          <button type="submit" className="primary-btn" disabled={profileSaving}>
            {profileSaving ? "Saving…" : "Save contact"}
          </button>
        </form>
      </section>

      <section className="settings-card pw-card" aria-label="Change password">
        <div className="section-row">
          <h2 className="settings-card-title">Password</h2>
          <button
            type="button"
            className="selection-clear-btn"
            onClick={() => {
              setPwFeedback(null);
              setPwOpen((prev) => !prev);
            }}
          >
            {pwOpen ? "Cancel" : "Change"}
          </button>
        </div>

        {pwFeedback && (
          <p className={pwFeedback.type === "error" ? "error-banner" : "ok-banner"}>
            {pwFeedback.text}
          </p>
        )}

        {pwOpen && (
          <form className="pw-form" onSubmit={handlePasswordSubmit}>
            <input
              id="settings-pw-current"
              type="password"
              className="text-input pw-input"
              aria-label="Current password"
              placeholder="Current password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <input
              id="settings-pw-new"
              type="password"
              className="text-input pw-input"
              aria-label="New password"
              placeholder="New password (6+ chars)"
              autoComplete="new-password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <input
              id="settings-pw-confirm"
              type="password"
              className="text-input pw-input"
              aria-label="Confirm new password"
              placeholder="Confirm new password"
              autoComplete="new-password"
              minLength={6}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <button type="submit" className="secondary-btn full-width-btn pw-submit-btn" disabled={pwSaving}>
              {pwSaving ? "Saving…" : "Update"}
            </button>
          </form>
        )}
      </section>

      {isSupervisor && (
        <section className="settings-card" aria-label="Worker accounts">
          <div className="section-row">
            <h2 className="settings-card-title">Workers ({accounts.length})</h2>
            <span className="muted">{activeCount} active</span>
          </div>

          <div className="modal-filters">
            <div style={{ width: 124, flexShrink: 0 }}>
              <GlideSelect
                options={blockOptions}
                value={blockFilter}
                ariaLabel="Filter accounts by block"
                showTags
                fullWidth
                accentColor="#8ec07c"
                surfaceColor="#3c3836"
                highlightColor="#504945"
                textColor="#ebdbb2"
                size="sm"
                radius={6}
                menuWidth={156}
                onChange={(val) => setBlockFilter(val)}
              />
            </div>
            <input
              type="text"
              className="text-input"
              placeholder="Search…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {acctFeedback && (
            <p className={acctFeedback.type === "error" ? "error-banner" : "ok-banner"}>
              {acctFeedback.text}
            </p>
          )}

          <div className="settings-accounts-list">
            {acctLoading ? (
              <p className="muted">Loading accounts…</p>
            ) : (
              visibleAccounts.map((acc) => (
                <div key={acc.id} className="account-row">
                  <div className="account-row-main">
                    <span
                      className="worker-dot"
                      style={{ background: acc.worker_color }}
                      aria-hidden="true"
                    />
                    <div className="account-row-meta">
                      <span className="worker-title">
                        <strong>{acc.username}</strong> · {acc.worker_name}
                      </span>
                      <span className="muted">
                        {acc.assigned_count} assigned · {acc.completed_count} done
                        {acc.contact_no ? ` · ${acc.contact_no}` : ""}
                      </span>
                      {acc.email && (
                        <span className="account-email-line">
                          {acc.email}
                          {acc.has_google ? " · Google" : ""}
                        </span>
                      )}
                    </div>
                  </div>

                  {editingUserId === acc.id && editingMode === "password" ? (
                    <div className="account-row-edit">
                      <input
                        type="password"
                        className="worker-name-input"
                        placeholder="New pass (6+)"
                        value={draftPassword}
                        onChange={(e) => setDraftPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleResetPassword(acc.id);
                          if (e.key === "Escape") {
                            setEditingUserId(null);
                            setEditingMode(null);
                            setDraftPassword("");
                          }
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => handleResetPassword(acc.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => {
                          setEditingUserId(null);
                          setEditingMode(null);
                          setDraftPassword("");
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : editingUserId === acc.id && editingMode === "email" ? (
                    <div className="account-row-edit">
                      <input
                        type="email"
                        className="worker-name-input worker-email-input"
                        placeholder="worker@gmail.com"
                        value={draftEmail}
                        onChange={(e) => setDraftEmail(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveWorkerEmail(acc.id);
                          if (e.key === "Escape") {
                            setEditingUserId(null);
                            setEditingMode(null);
                            setDraftEmail("");
                          }
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => handleSaveWorkerEmail(acc.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => {
                          setEditingUserId(null);
                          setEditingMode(null);
                          setDraftEmail("");
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className="account-row-actions">
                      <button
                        type="button"
                        className="mini-btn"
                        title="Link Google email"
                        onClick={() => {
                          setEditingUserId(acc.id);
                          setEditingMode("email");
                          setDraftEmail(acc.email || "");
                        }}
                      >
                        Email
                      </button>
                      <button
                        type="button"
                        className="mini-btn"
                        title="Reset password"
                        onClick={() => {
                          setEditingUserId(acc.id);
                          setEditingMode("password");
                          setDraftPassword("");
                        }}
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        className={`mini-btn${acc.is_active ? " is-active-pill" : " is-disabled-pill"}`}
                        onClick={() => handleToggleActive(acc)}
                      >
                        {acc.is_active ? "Active" : "Disabled"}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </aside>
  );
}
