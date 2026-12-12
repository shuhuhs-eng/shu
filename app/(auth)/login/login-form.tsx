"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { adminSignInAction, signInAction } from "@/lib/auth/actions";
import { initialAuthActionState } from "@/lib/auth/types";
import { SubmitButton } from "@/components/auth/submit-button";
import { PendingFieldset } from "@/components/auth/pending-fieldset";
import { FormErrorBanner, FormSuccessBanner } from "@/components/auth/form-messages";
import { TextField } from "@/components/auth/text-field";
import { PasswordField } from "@/components/auth/password-field";
import { TurnstileWidget } from "@/components/security/turnstile-widget";

type Props = {
  /**
   * ログイン入口の役割。指定すると見出し・補助文・新規登録リンク・
   * 別入口への切り替えリンクが役割別になり、ログイン成功後の遷移先も
   * その役割専用（determineRoleEntryPath）になる。
   * 省略時（共通 /login）は従来どおりの汎用ログイン画面のまま。
   * 認証ロジック（signInAction・validation・エラーハンドリング）は
   * mode の有無に関わらず完全に同一のものを使う（複製しない）。
   */
  mode?: "stylist" | "salon" | "admin";
};

const COPY = {
  stylist: {
    heading: "ログイン",
    subtext: "診断・プロフィール・スカウトを利用する",
    // 美容師ログイン画面には新規登録・診断への案内を置かない（登録画面 /signup 自体は残る）。
    signupHref: null,
    signupLabel: null,
    crossLinkHref: "/salon/login",
    crossLinkLabel: "サロンの方はこちら",
  },
  salon: {
    heading: "サロンログイン",
    subtext: "採用・サロンらしさ・マッチングを利用する",
    signupHref: "/signup/salon",
    signupLabel: "新規登録はこちら",
    crossLinkHref: "/stylist/login",
    crossLinkLabel: "美容師の方はこちら",
  },
  admin: {
    heading: "管理者ログイン",
    subtext: "運営の方専用のログインです",
    // 管理者の新規登録は無い。サロン名・店舗情報は入力しない。
    signupHref: null,
    signupLabel: null,
    crossLinkHref: "/",
    crossLinkLabel: "HOME",
  },
} as const;

export function LoginForm({ mode }: Props) {
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "";
  const resetSuccess = searchParams.get("reset") === "success";
  const [state, formAction] = useActionState(mode === "admin" ? adminSignInAction : signInAction, initialAuthActionState);

  // ★ログイン失敗時に入力内容が全消去される問題の修正。
  // Reactのform action（<form action={formAction}>）は、action完了後に
  // 非制御な入力をリセットしてしまう仕様のため、メール・パスワードを
  // 制御コンポーネント化し、明示的に管理する。
  //   ・メールアドレス: 失敗理由を問わず常に保持する（再入力させない）。
  //   ・パスワード: サーバーが「メールアドレスまたはパスワードが違う」と判定したとき
  //     （state.credentialsRejected）だけ空欄へ戻す。CAPTCHA未完了・試行制限・
  //     入力形式エラーなど、パスワードの誤りと判定していない失敗では消さない。
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  // 送信結果が変わったときだけ、描画中にパスワード欄を空にする（effect内でのsetStateによる余分な再描画を避ける）。
  const [handledState, setHandledState] = useState(state);
  if (handledState !== state) {
    setHandledState(state);
    if (state.credentialsRejected) {
      setPassword("");
    }
  }
  // 送信中は入力欄が無効になりフォーカスが外れるため、結果が返ったら直すべき欄へ戻す
  // （該当の欄が無い失敗は、エラー表示へ移して内容を読めるようにする）。
  useEffect(() => {
    if (state.fieldErrors?.email) {
      emailRef.current?.focus();
    } else if (state.credentialsRejected || state.fieldErrors?.password) {
      passwordRef.current?.focus();
    } else if (state.error) {
      errorRef.current?.focus();
    }
  }, [state]);

  const copy = mode ? COPY[mode] : null;

  return (
    <div className="space-y-5">
      <h1 className="font-serif text-2xl font-bold text-ink">{copy?.heading ?? "ログイン"}</h1>
      {copy?.subtext && <p className="text-[13.5px] text-sub">{copy.subtext}</p>}

      {resetSuccess && (
        <FormSuccessBanner message="パスワードを更新しました。新しいパスワードでログインしてください。" />
      )}
      <FormErrorBanner ref={errorRef} message={state.error} />

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        {mode && <input type="hidden" name="entryMode" value={mode} />}
        <PendingFieldset>
          <div className="space-y-4">
            <TextField
              id="email"
              name="email"
              label="メールアドレス"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              errors={state.fieldErrors?.email}
              inputRef={emailRef}
              announceErrors={false}
            />
            <PasswordField
              id="password"
              name="password"
              label="パスワード"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              errors={state.fieldErrors?.password}
              inputRef={passwordRef}
              announceErrors={false}
            />
          </div>
        </PendingFieldset>
        <TurnstileWidget resetKey={state} />
        <SubmitButton pendingText="ログイン中...">ログイン</SubmitButton>
      </form>

      <div className="flex items-center justify-between text-[13px] text-sub">
        <Link href="/reset-password" className="underline">
          パスワードをお忘れですか？
        </Link>
        {mode === "stylist" || mode === "admin" ? null : (
          <Link href={copy?.signupHref ?? "/signup"} className="underline">
            {copy?.signupLabel ?? "新規登録はこちら"}
          </Link>
        )}
      </div>

      {copy && (
        <p className="text-center text-[13px] text-sub">
          <Link href={copy.crossLinkHref} className="underline">
            {copy.crossLinkLabel}
          </Link>
        </p>
      )}

      <p className="mt-3 text-center text-[13px] text-sub">
        <Link href="/account-recovery" className="underline">
          登録メールアドレスが分からない方
        </Link>
      </p>
    </div>
  );
}
