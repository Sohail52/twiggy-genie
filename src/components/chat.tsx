"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ChatSummary } from "@/genie/store";
import type { GenieMessage } from "@/genie/types";
import { callApi } from "@/lib/client";
import { ChatHistory } from "./chat-history";
import { ErrorText } from "./error-text";
import { Icon, Lamp } from "./icons";
import { OrderPreview } from "./order-preview";
import { OrderTracker } from "./order-tracker";
import { SimilarDishes, type SimilarCard } from "./similar-dishes";
import { ToolTrace } from "./tool-trace";
import { useAction } from "./use-action";
import { speak, useVoice } from "./use-voice";

const transport = new DefaultChatTransport<GenieMessage>({
  api: "/api/chat",
  // The server keeps the history, so only the new message is sent.
  prepareSendMessagesRequest: ({ id, messages }) => ({
    body: {
      conversationId: id,
      message: messages
        .at(-1)!
        .parts.map((part) => (part.type === "text" ? part.text : ""))
        .join(""),
    },
  }),
});

/** The transport reports a refusal as the raw response body. */
function errorText(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return "Genie could not be reached. Check your connection and try again.";
  }
}

const spokenText = ({ parts }: GenieMessage) =>
  parts.map((part) => (part.type === "text" ? part.text : "")).join(" ");

const isDone = (part: GenieMessage["parts"][number]) =>
  part.type === "dynamic-tool" && part.state === "output-available";

interface ConversationProps {
  greeting: string;
  /** The profile line under the message box. */
  rules: React.ReactNode;
  conversationId: string;
  initialMessages: GenieMessage[];
  onBusy: (busy: boolean) => void;
  suggestions: string[];
  similar: SimilarCard[];
}

type Props = Omit<ConversationProps, "onBusy"> & { history: ChatSummary[] };

/** The open conversation, with the older ones beside it. */
export function Chat({ conversationId, initialMessages, history, ...rest }: Props) {
  // Kept in state because the page reloads its data while a chat is open.
  const [chat, setChat] = useState({ id: conversationId, messages: initialMessages });
  // Only for smaller screens, where the list covers the conversation.
  const [listOpen, setListOpen] = useState(false);
  const [answering, setAnswering] = useState(false);
  const { busy: loading, error, run } = useAction();
  const busy = answering || loading;

  function show(id: string, messages: GenieMessage[]) {
    setChat({ id, messages });
    setListOpen(false);
  }
  const open = (id: string) =>
    run(async () => show(id, await callApi<GenieMessage[]>("GET", `/api/chat/${id}`)));

  const newChat = (className: string) => (
    <button
      onClick={() => show(crypto.randomUUID(), [])}
      disabled={busy}
      className={`button-quiet ${className}`}
    >
      <Icon name="plus" className="size-4" />
      New chat
    </button>
  );

  return (
    <section aria-label="Chat with Genie" className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex justify-between gap-2 xl:hidden">
        <button
          onClick={() => setListOpen(!listOpen)}
          aria-expanded={listOpen}
          className="button-quiet"
        >
          <Icon name="history" className="size-4" />
          History
        </button>
        {newChat("")}
      </div>
      <div className="relative flex min-h-0 flex-1 gap-8">
        <ChatHistory
          chats={history}
          openId={chat.id}
          busy={busy}
          error={error}
          onOpen={open}
          className={listOpen ? "max-xl:absolute max-xl:inset-0 max-xl:z-10" : "max-xl:hidden"}
        >
          {newChat("mb-5 w-full max-xl:hidden")}
        </ChatHistory>
        <Conversation
          key={chat.id}
          conversationId={chat.id}
          initialMessages={chat.messages}
          onBusy={setAnswering}
          {...rest}
        />
      </div>
    </section>
  );
}

function Conversation({
  conversationId,
  initialMessages,
  greeting,
  rules,
  suggestions,
  similar,
  onBusy,
}: ConversationProps) {
  const router = useRouter();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const spoken = useRef(false);
  const { messages, sendMessage, status, error, clearError } = useChat<GenieMessage>({
    id: conversationId,
    messages: initialMessages,
    transport,
    // A spoken message gets a spoken answer. A typed one stays silent.
    onFinish: ({ message }) => {
      if (spoken.current) speak(spokenText(message));
      // Puts this chat at the top of the history.
      router.refresh();
    },
  });
  const busy = status === "submitted" || status === "streaming";
  // A new chat has the message box in the middle. The first message sends it to the bottom.
  const empty = messages.length === 0;
  useEffect(() => onBusy(busy), [busy, onBusy]);

  // Every finished tool call may have changed the cart, so load it again.
  const finishedCalls = messages.reduce((sum, { parts }) => sum + parts.filter(isDone).length, 0);
  const seenCalls = useRef(finishedCalls);
  useEffect(() => {
    if (finishedCalls === seenCalls.current) return;
    seenCalls.current = finishedCalls;
    router.refresh();
  }, [finishedCalls, router]);

  // Follow new content, including cards that grow later, unless the user has scrolled up.
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  useEffect(() => {
    const box = log.current!;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) box.scrollTop = box.scrollHeight;
    });
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, []);

  function send(message: string, bySpeech = false) {
    if (busy || !message.trim()) return;
    spoken.current = bySpeech;
    clearError();
    atEnd.current = true;
    void sendMessage({ text: message.trim() });
    setText("");
  }

  const voice = useVoice((heard, final) => {
    if (final) send(heard, true);
    else setText(heard);
  });

  // One live tracker for each order: the newest mention wins.
  const trackerAt = new Map<string, string>();
  for (const message of messages) {
    message.parts.forEach((part, index) => {
      if (part.type === "data-order") trackerAt.set(part.data.orderId, `${message.id}-${index}`);
    });
  }

  function renderPart(message: GenieMessage, part: GenieMessage["parts"][number], index: number) {
    const key = `${message.id}-${index}`;
    switch (part.type) {
      case "text":
        return (
          <p key={key} className="break-words whitespace-pre-line">
            {part.text}
          </p>
        );
      case "dynamic-tool":
        return <ToolTrace key={key} part={part} />;
      case "data-preview": {
        const waiting = !busy && message === messages.at(-1);
        return (
          <OrderPreview
            key={key}
            preview={part.data}
            onAnswer={
              waiting
                ? (answer) => (answer === "yes" ? send("Yes") : input.current?.focus())
                : undefined
            }
          />
        );
      }
      case "data-order":
        return trackerAt.get(part.data.orderId) === key ? (
          <OrderTracker key={key} orderId={part.data.orderId} />
        ) : null;
      default:
        return null;
    }
  }

  return (
    <div
      className={`flex min-w-0 flex-1 flex-col ${empty ? "justify-center-safe gap-5 overflow-y-auto" : "gap-4"}`}
    >
      {empty ? (
        <div className="text-center">
          <Lamp className="mx-auto size-12" />
          <h1 className="mt-3 text-4xl leading-tight font-bold">{greeting}</h1>
          <p className="text-lg text-muted">What do you feel like eating?</p>
        </div>
      ) : (
        <h1 className="sr-only">Genie</h1>
      )}
      <div
        ref={log}
        role="log"
        onScroll={({ currentTarget: box }) => {
          // Content can grow before this event arrives, so only moving up counts as leaving.
          if (box.scrollTop < lastTop.current) atEnd.current = false;
          if (box.scrollHeight - box.scrollTop - box.clientHeight < 40) atEnd.current = true;
          lastTop.current = box.scrollTop;
        }}
        className={empty ? "" : "flex-1 overflow-y-auto pr-2"}
      >
        <div className="mx-auto max-w-3xl space-y-5">
          {messages.map((message) =>
            message.role === "user" ? (
              <div
                key={message.id}
                className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-2 text-white"
              >
                {message.parts.map((part, index) => renderPart(message, part, index))}
              </div>
            ) : (
              <div key={message.id} className="max-w-xl space-y-2">
                {message.parts.map((part, index) => renderPart(message, part, index))}
              </div>
            ),
          )}
          {status === "submitted" && <p className="text-muted">Thinking…</p>}
          <ErrorText>{error ? errorText(error) : voice.problem}</ErrorText>
        </div>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          send(text);
        }}
        className="mx-auto flex w-full max-w-3xl items-center gap-2 rounded-2xl border border-line bg-card p-2 shadow-sm has-[input:focus-visible]:border-brand"
      >
        <label className="grow">
          <span className="sr-only">Message to Genie</span>
          <input
            ref={input}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={1000}
            autoComplete="off"
            placeholder="Something spicy under ₹300"
            className="min-h-11 w-full px-3 outline-none"
          />
        </label>
        {voice.supported && (
          <button
            type="button"
            onClick={voice.toggle}
            disabled={busy}
            aria-pressed={voice.listening}
            className={voice.listening ? "button" : "button-quiet border-transparent"}
          >
            <Icon name="mic" />
            <span className={voice.listening ? "" : "sr-only"}>
              {voice.listening ? "Listening…" : "Speak"}
            </span>
          </button>
        )}
        <button disabled={busy || !text.trim()} className="button px-3">
          <Icon name="send" />
          <span className="sr-only">Send</span>
        </button>
      </form>
      {empty && (
        <div className="mx-auto w-full max-w-3xl">
          <ul aria-label="Ideas" className="mb-4 flex flex-wrap justify-center gap-2">
            {suggestions.map((suggestion) => (
              <li key={suggestion}>
                <button
                  onClick={() => send(suggestion)}
                  className="chip min-h-10 cursor-pointer hover:border-brand hover:text-brand"
                >
                  {suggestion}
                </button>
              </li>
            ))}
          </ul>
          {rules}
          {similar.length > 0 && (
            <div className="mt-8">
              <SimilarDishes
                dishes={similar}
                onPick={({ name, restaurant }) => send(`Order the ${name} from ${restaurant}`)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
