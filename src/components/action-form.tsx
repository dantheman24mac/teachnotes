"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { PendingSubmitButton } from "./pending-submit-button";

function SubmitWatcher({ onSettled }: { onSettled: () => void }) {
  const { pending } = useFormStatus();
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending) wasPending.current = true;
    else if (wasPending.current) {
      wasPending.current = false;
      onSettled();
    }
  }, [pending, onSettled]);
  return null;
}

type Props = {
  action: (formData: FormData) => void | Promise<void>;
  className?: string;
  buttonClassName?: string;
  buttonLabel: ReactNode;
  pendingText: string;
  successText: string;
  footer?: ReactNode;
  children: ReactNode;
};

export function ActionForm({ action, className, buttonClassName, buttonLabel, pendingText, successText, footer, children }: Props) {
  const [message, setMessage] = useState("");
  const handleSettled = useCallback(() => setMessage(successText), [successText]);
  return (
    <form action={action} className={className} onSubmit={() => setMessage("")}>
      {children}
      <SubmitWatcher onSettled={handleSettled} />
      <PendingSubmitButton type="submit" className={buttonClassName} pendingText={pendingText}>{buttonLabel}</PendingSubmitButton>
      <p className="form-help" role="status" aria-live="polite">{message}</p>
      {footer}
    </form>
  );
}
