type FormErrorBannerProps = {
  message?: string;
  /** 送信後にフォーカスを移すための参照（tabIndex=-1 なのでフォーカスできるが、Tab順には入らない）。 */
  ref?: React.Ref<HTMLParagraphElement>;
};

/**
 * フォーム全体のエラーメッセージ（赤系バナー）。role="alert" でスクリーンリーダーにも通知する。
 * 警告として読み上げるのはこのバナーだけ（入力欄ごとのエラーは aria-describedby で欄に結びつける）。
 */
export function FormErrorBanner({ message, ref }: FormErrorBannerProps) {
  if (!message) return null;
  return (
    <p
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="rounded-xl border border-[#C24545]/30 bg-[#C24545]/10 px-4 py-3 text-[13.5px] leading-relaxed text-[#8A2E2E]"
    >
      {message}
    </p>
  );
}

/** フォーム全体の成功メッセージ（緑系バナー）。 */
export function FormSuccessBanner({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p
      role="status"
      className="rounded-xl border border-[#2E8B7F]/30 bg-[#2E8B7F]/10 px-4 py-3 text-[13.5px] leading-relaxed text-[#1E5D53]"
    >
      {message}
    </p>
  );
}

/**
 * 個別入力欄の下に出す軽量なフィールドエラー。入力欄の aria-describedby から参照される。
 * announce=false のときは role="alert" を付けない。フォーム全体のバナー（FormErrorBanner）で通知し、
 * 送信後に該当の欄へフォーカスを移すフォーム（ログイン）で、同じエラーを二重に読み上げないため。
 * 既定（true）は従来どおり。バナーの無いフォーム（プロフィール等）では、これが唯一の通知になる。
 */
export function FieldError({ messages, announce = true }: { messages?: string[]; announce?: boolean }) {
  if (!messages || messages.length === 0) return null;
  return (
    <p className="mt-1 text-[12.5px] text-[#8A2E2E]" role={announce ? "alert" : undefined}>
      {messages[0]}
    </p>
  );
}
