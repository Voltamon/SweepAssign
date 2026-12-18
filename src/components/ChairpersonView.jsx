import { useEffect, useMemo, useState } from "react";
import { BLOCK_COLORS } from "../config/mapConfig.js";
import { apiRequest } from "../services/apiClient.js";
import { AccountBar } from "./AccountBar.jsx";
import GlideSelect from "./GlideSelect.jsx";

export function ChairpersonView({ user, blocks = [], onBack, onOpenSettings, onLogout }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingWardId, setSavingWardId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiRequest("/api/wards")
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAssignSupervisor = async (wardId, supervisorId) => {
    setSavingWardId(wardId);
    setError(null);
    try {
      const res = await apiRequest(`/api/wards/${encodeURIComponent(wardId)}/supervisor`, {
        method: "PUT",
        body: JSON.stringify({ supervisor_id: supervisorId ? Number(supervisorId) : null }),
      });
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingWardId(null);
    }
  };

  const blockStats = useMemo(() => {
    const map = new Map();
    for (const bf of blocks) {
      const p = bf.properties || {};
      if (p.block) map.set(p.block, p.count ?? 0);
    }
    return map;
  }, [blocks]);

  return (
    <div id="app" className="chairperson-page">
      <div className="chairperson-shell">
        <header className="chairperson-header">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {onBack && (
                <button type="button" className="btn btn-secondary" onClick={onBack}>
                  ← Back to Map
                </button>
              )}
              <span className="route-access-badge">/chairperson</span>
            </div>
            <h1>{data?.borough?.label || "Borough 1"} — Ward Overview</h1>
            <p className="muted">Assigned ward supervisors and their blocks</p>
          </div>
          <div style={{ width: 280 }}>
            <AccountBar
              user={user}
              onOpenSettings={onOpenSettings}
              onLogout={onLogout}
            />
          </div>
        </header>

        {error && <p className="error-banner">{error}</p>}
        {loading && <p className="muted">Loading wards and supervisors…</p>}

        {!loading && data?.wards && (
          <div className="wards-grid">
            {data.wards.map((ward) => {
              const sup = ward.supervisor;
              const wardHouses = ward.blocks.reduce(
                (sum, code) => sum + (blockStats.get(code) ?? 0),
                0
              );
              return (
                <section key={ward.id} className="settings-card ward-card">
                  <div className="section-row">
                    <h2 className="settings-card-title">{ward.label}</h2>
                    <span className="muted">
                      {ward.blocks.length} blocks · {wardHouses.toLocaleString()} houses
                    </span>
                  </div>

                  <div className="ward-supervisor-box">
                    <div className="section-row">
                      <span className="worker-meta-label">Supervisor</span>
                      <div style={{ minWidth: 210 }}>
                        <GlideSelect
                          id={`ward-supervisor-${ward.id}`}
                          options={[
                            { value: "", label: "Unassigned" },
                            ...(data.supervisors || []).map((s) => ({
                              value: String(s.id),
                              label: s.display_name,
                              tag: `@${s.username}`,
                            })),
                          ]}
                          value={sup?.id ? String(sup.id) : ""}
                          placeholder="Unassigned"
                          ariaLabel={`Assign supervisor for ${ward.label}`}
                          showTags
                          fullWidth
                          accentColor="#8ec07c"
                          surfaceColor="#3c3836"
                          highlightColor="#504945"
                          textColor="#ebdbb2"
                          size="md"
                          radius={6}
                          menuWidth={240}
                          placement="bottom"
                          align="right"
                          popDuration={180}
                          glideDuration={220}
                          disabled={savingWardId === ward.id}
                          onChange={(val) => handleAssignSupervisor(ward.id, val)}
                        />
                      </div>
                    </div>
                    {sup ? (
                      <div className="ward-supervisor-info">
                        <strong>{sup.display_name}</strong>
                        <span className="muted">
                          @{sup.username}
                          {sup.email ? ` · ${sup.email}` : ""}
                          {sup.contact_no ? ` · ${sup.contact_no}` : ""}
                        </span>
                      </div>
                    ) : (
                      <span className="muted">Unassigned</span>
                    )}
                  </div>

                  <div className="ward-blocks-list">
                    {ward.blocks.map((code) => (
                      <div key={code} className="ward-block-chip">
                        <span
                          className="block-chip-dot"
                          style={{ background: BLOCK_COLORS[code] || "#928374" }}
                        />
                        <strong>Block {code}</strong>
                        <span className="muted">
                          {(blockStats.get(code) ?? 0).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
