export function UserAvatar({ name, photoUrl, size = "md" }) {
  const iconSize = size === "sm" ? 16 : size === "lg" ? 30 : 19;

  return (
    <div
      className={`avatar-frame avatar-frame-${size}`}
      aria-label={`${name || "User"} picture`}
    >
      {photoUrl ? (
        <img className="avatar-frame-img" src={photoUrl} alt={name || "User"} />
      ) : (
        <svg
          viewBox="0 0 24 24"
          width={iconSize}
          height={iconSize}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
      )}
    </div>
  );
}
