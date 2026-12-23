/** Line icons on a 24 × 24 grid, drawn in the colour of the text around them. */
const PATHS = {
  chat: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  browse: "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM16 16l5 5",
  orders: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  connect: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  profile: "M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0",
  cart: "M5 8h14l1 13H4zM9 11V7a3 3 0 0 1 6 0v4",
  pin: "M12 21c5-6 7-9 7-12a7 7 0 0 0-14 0c0 3 2 6 7 12zM12 7a2 2 0 1 0 0 4a2 2 0 0 0 0-4z",
  leaf: "M5 19C3 9 10 4 20 4c0 10-5 17-15 15zM5 19l8-8",
  shield: "M12 3l8 3v6c0 5-4 8-8 9c-4-1-8-4-8-9V6zM8.5 12l2.5 2.5l4.5-5",
  wallet: "M4 7h16v13H4zM4 7l11-4v4M15 13h2",
  clock: "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3 3",
  history: "M4 4v5h5M4.5 9a8.5 8.5 0 1 1-1 4M12 8v4.5l3 2",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  send: "M4 12L20 4l-5 16l-4-7zM11 13l9-9",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Twiggy's mark: a magic lamp that is also a serving pot. */
export function Lamp({ className = "size-9" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className={`shrink-0 ${className}`}>
      <rect width="48" height="48" rx="14" fill="#c93408" />
      <path d="M9 24c5 0 5-3 14-3s13 1 16-5c3 9-3 17-13 18h-5c-6 0-8-6-12-10z" fill="#ffb627" />
      <path d="M17 39h13l-3-5h-7zM19 20c0-5 9-5 9 0z" fill="#fff3e2" />
      <circle cx="23.5" cy="13.5" r="2" fill="#fff3e2" />
    </svg>
  );
}

/** The square mark that food in India carries: green for veg, brown for egg, red for non-veg. */
const DIET_MARK = { veg: "#1f7043", egg: "#9a6200", nonveg: "#a3231c" };

export function DietMark({ type }: { type: keyof typeof DIET_MARK }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0">
      <rect
        x="1"
        y="1"
        width="14"
        height="14"
        rx="2"
        fill="none"
        stroke={DIET_MARK[type]}
        strokeWidth="1.5"
      />
      <circle cx="8" cy="8" r="3.5" fill={DIET_MARK[type]} />
    </svg>
  );
}
