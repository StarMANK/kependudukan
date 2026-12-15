"use client";

export function ConfirmForm({
  action,
  message,
  children,
}: {
  action: string | ((formData: FormData) => Promise<void>);
  message: string;
  children: React.ReactNode;
}) {
  return (
    <form
      method="post"
      action={action}
      className="inline-form"
      onSubmit={(e) => {
        if (!confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </form>
  );
}