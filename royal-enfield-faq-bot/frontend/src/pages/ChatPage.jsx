import { useEffect, useMemo, useRef, useState } from "react";
import MessageBubble from "../components/chat/MessageBubble.jsx";
import Composer from "../components/chat/Composer.jsx";
import EmptyState from "../components/chat/EmptyState.jsx";
import CategorySelect from "../components/common/CategorySelect.jsx";
import ErrorBanner from "../components/common/ErrorBanner.jsx";
import LoadingDots from "../components/common/LoadingDots.jsx";
import { sendChat, ApiError } from "../api/client.js";
import { useSessionId } from "../hooks/useSessionId.js";
import { buildCategoryColorMap } from "../lib/palette.js";
import "./ChatPage.css";

let nextMessageId = 1;

export default function ChatPage({ categoriesState, backendStatus }) {
  const [messages, setMessages] = useState([]);
  const [isSending, setIsSending] = useState(false);
  const [category, setCategory] = useState("");
  const { sessionId, setSessionId } = useSessionId();
  const logRef = useRef(null);

  const { categories, status: categoriesStatus } = categoriesState;
  const categoryColorMap = useMemo(() => buildCategoryColorMap(categories), [categories]);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, isSending]);

  async function handleSend(question) {
    const userMessage = { id: nextMessageId++, role: "user", text: question };
    setMessages((prev) => [...prev, userMessage]);
    setIsSending(true);

    try {
      const response = await sendChat({
        question,
        session_id: sessionId,
        category: category || undefined,
      });
      setSessionId(response.session_id);
      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId++,
          role: "assistant",
          text: response.answer,
          sources: response.sources,
        },
      ]);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Something went wrong sending that question. Please try again.";
      setMessages((prev) => [...prev, { id: nextMessageId++, role: "error", text: message }]);
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="chat-page">
      <div className="chat-page__toolbar">
        <CategorySelect
          id="chat-category-filter"
          label="Restrict to category"
          value={category}
          onChange={setCategory}
          categories={categories}
          status={categoriesStatus}
        />
        {sessionId && (
          <span className="chat-page__session" title={sessionId}>
            Session active
          </span>
        )}
      </div>

      {backendStatus === "offline" && (
        <div className="chat-page__banner">
          <ErrorBanner
            kind="network"
            title="Backend offline"
            message="Could not reach the FAQ bot backend. Start the FastAPI server, then send a message to try again."
          />
        </div>
      )}

      <div className="chat-page__log" ref={logRef} aria-live="polite">
        {messages.length === 0 ? (
          <EmptyState onExampleClick={handleSend} />
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              categoryColorMap={categoryColorMap}
            />
          ))
        )}

        {isSending && (
          <div className="chat-message chat-message--assistant">
            <div className="chat-bubble chat-bubble--assistant chat-bubble--typing">
              <LoadingDots label="Waiting for answer" />
            </div>
          </div>
        )}
      </div>

      <Composer onSend={handleSend} disabled={isSending} />
      <p className="chat-page__hint">Press Enter to send, Shift+Enter for a new line.</p>
    </div>
  );
}
