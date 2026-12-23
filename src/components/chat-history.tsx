import type { ChatSummary } from "@/genie/store";
import { dayLabel } from "@/lib/format";
import { ErrorText } from "./error-text";

interface Props {
  chats: ChatSummary[];
  /** The chat on screen. */
  openId: string;
  busy: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  className: string;
  children: React.ReactNode;
}

/** The user's chats, newest first. Picking one opens it in place, ready to continue. */
export function ChatHistory({ chats, openId, busy, error, onOpen, className, children }: Props) {
  return (
    <nav
      aria-label="Your chats"
      className={`overflow-y-auto border-line bg-paper xl:w-60 xl:shrink-0 xl:border-r xl:pr-5 ${className}`}
    >
      {children}
      <h2 className="px-3 pb-1 text-lg font-bold">Your chats</h2>
      <ErrorText>{error}</ErrorText>
      {chats.length === 0 && (
        <p className="px-3 text-sm text-muted">Your chats with Genie will be listed here.</p>
      )}
      <ul>
        {chats.map(({ id, title, updatedAt }) => (
          <li key={id}>
            <button
              onClick={() => onOpen(id)}
              disabled={busy}
              aria-current={id === openId ? "true" : undefined}
              className="w-full cursor-pointer rounded-xl px-3 py-2 text-left hover:bg-brand-soft disabled:cursor-default aria-[current=true]:bg-brand-soft"
            >
              <span className="block truncate">{title}</span>
              <span className="block text-xs text-muted">{dayLabel(updatedAt)}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
