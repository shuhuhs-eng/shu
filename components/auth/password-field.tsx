"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { TextField } from "./text-field";

type Props = Omit<React.ComponentProps<typeof TextField>, "type" | "endAdornment">;

/**
 * 表示／非表示を切り替えられるパスワード欄。初期は伏せ字。
 * 切替ボタンは type="button"（押してもフォームを送信しない）。押せる範囲は 44px 角。
 */
export function PasswordField(props: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      endAdornment={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={props.id}
          aria-label={visible ? "パスワードを隠す" : "パスワードを表示"}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-charcoal"
        >
          {visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
        </button>
      }
    />
  );
}
