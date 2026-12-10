export function LoadingBanner({ visible, message }) {
  if (!visible) return null;
  return (
    <div className="loading-banner" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
