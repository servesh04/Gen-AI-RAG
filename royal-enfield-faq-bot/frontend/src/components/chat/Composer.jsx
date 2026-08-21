import { useRef, useState } from "react";
import "./Composer.css";

export default function Composer({ onSend, disabled }) {
  const [value, setValue] = useState("");
  const textareaRef = useRef(null);

  function autoResize() {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }

  function handleSubmit(event) {
    event.preventDefault();
    const question = value.trim();
    if (!question || disabled) return;
    setValue("");
    requestAnimationFrame(autoResize);
    onSend(question);
  }

  function handleKeyDown(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSubmit(event);
    }
  }

  return (
    <form className="composer" onSubmit={handleSubmit} autoComplete="off">
      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder="Ask about warranty, booking, service intervals, EMI…"
        aria-label="Type your question"
        maxLength={1000}
        onChange={(event) => {
          setValue(event.target.value);
          autoResize();
        }}
        onKeyDown={handleKeyDown}
      />
      <button type="submit" className="composer__send" disabled={disabled || !value.trim()}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M3 11.5L21 3l-8.5 18-2.5-7.5L3 11.5z" fill="currentColor" />
        </svg>
        Send
      </button>
    </form>
  );
}
