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

  return (
    <section
      aria-label="Chat with Genie"
      className="flex h-[calc(100dvh-10.5rem)] min-h-112 flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-xs max-md:h-[calc(100dvh-16rem)]"
    >
      <div className="flex min-h-16 items-center gap-2 border-b border-line px-4 py-2">
        <Lamp />
        <h2 className="mr-auto text-xl leading-tight font-bold">Genie</h2>
        <button
          onClick={() => setListOpen(!listOpen)}
          aria-expanded={listOpen}
          className="button-quiet xl:hidden"
        >
          <Icon name="history" className="size-4 max-sm:hidden" />
          History
        </button>
        <button
          onClick={() => show(crypto.randomUUID(), [])}
          disabled={busy}
          className="button-quiet"
        >
          <Icon name="plus" className="size-4 max-sm:hidden" />
          New chat
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <ChatHistory
          chats={history}
          openId={chat.id}
          busy={busy}
          error={error}
          onOpen={open}
          className={listOpen ? "max-xl:absolute max-xl:inset-0 max-xl:z-10" : "max-xl:hidden"}
        />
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
  suggestions,
  similar,
  onBusy,
}: ConversationProps) {
  const router = useRouter();
  const [text, setText] = useState("");
  // Ideas are for arriving. Once the user has said something, they are in the way.
  const [arrived, setArrived] = useState(true);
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
    setArrived(false);
    clearError();
    atEnd.current = true;
    void sendMessage({ text: message.trim() });
    setText("");
  }

  const voice = useVoice((heard, final) => {
    if (final) send(heard, true);
    else setText(heard);
  });

  const orderWaiting = messages.at(-1)?.parts.some((part) => part.type === "data-preview");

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
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        ref={log}
        role="log"
        onScroll={({ currentTarget: box }) => {
          // Content can grow before this event arrives, so only moving up counts as leaving.
          if (box.scrollTop < lastTop.current) atEnd.current = false;
          if (box.scrollHeight - box.scrollTop - box.clientHeight < 40) atEnd.current = true;
          lastTop.current = box.scrollTop;
        }}
        className="flex-1 overflow-y-auto px-4 py-5 sm:px-6"
      >
        <div className="space-y-4">
          {messages.length === 0 && (
            <div className="rounded-2xl bg-brand-soft p-5">
              <h3 className="text-2xl leading-tight font-bold">What do you feel like eating?</h3>
              <p className="mt-1 mb-4 max-w-lg">
                Tell me in your own words. I check your diet and allergies, fill the cart, and order
                only after you say yes.
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => send(suggestion)}
                    className="button-quiet text-left"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}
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
          {arrived && !orderWaiting && similar.length > 0 && (
            <SimilarDishes
              dishes={similar}
              onPick={({ name, restaurant }) => send(`Order the ${name} from ${restaurant}`)}
            />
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
        className="flex items-center gap-2 border-t border-line p-3"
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
            className="field mt-0"
          />
        </label>
        {voice.supported && (
          <button
            type="button"
            onClick={voice.toggle}
            disabled={busy}
            aria-pressed={voice.listening}
            className={voice.listening ? "button" : "button-quiet"}
          >
            <Icon name="mic" />
            <span className="max-sm:sr-only">{voice.listening ? "Listening…" : "Speak"}</span>
          </button>
        )}
        <button disabled={busy || !text.trim()} className="button">
          <Icon name="send" />
          <span className="max-sm:sr-only">Send</span>
        </button>
      </form>
    </div>
  );
}
