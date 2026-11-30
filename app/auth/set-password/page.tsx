import { SetPasswordGate } from "./gate";

/** 本部発行サロンのパスワード設定メールのリンク先。開いただけではトークンを消費せず、ボタンで初めて進む。 */
export default function SetPasswordPage() {
  return (
    <main className="mx-auto max-w-[560px] px-5 py-12">
      <h1 className="text-[20px] font-bold text-charcoal">パスワードの設定</h1>
      <p className="mt-4 text-[14px] leading-relaxed text-charcoal">続けるボタンを押すと、本人確認が完了し、パスワードを設定する画面へ進みます。リンクは一度だけ使えます。</p>
      <SetPasswordGate />
    </main>
  );
}
