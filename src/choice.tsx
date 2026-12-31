import { lang, languageOptions, unknown } from "./language";
import { useState } from "react";
import { Check, X } from "lucide-react";
export function Choice({
  label,
  items,
  value,
  set,
  kind,
  add,
  placeholder,
  disabled = false,
}: {
  label?: string;
  items: string[];
  value: string;
  set: (v: string) => void;
  kind: string;
  add: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const prompt =
    kind === "国籍"
      ? "填写国籍"
      : kind === "语言"
        ? "新增语言"
        : kind === "关联类型"
          ? "输入关联类型"
          : "新" + kind;
  const hintOnly = placeholder?.startsWith("选择") ?? false;
  const [adding, start] = useState(false),
    [text, write] = useState("");
  function save() {
    const v = kind === "语言" ? lang(text) : text.trim();
    if (kind === "语言" && v === unknown) return;
    if (
      !v ||
      (hintOnly && v === placeholder) ||
      (kind === "类型" && v === "选择类型") ||
      (kind === "国籍" && v === "选择国籍") ||
      (kind === "语言" && v === "选择语言") ||
      v === "__create__" ||
      (kind === "责任方式" && /[;；:：]/.test(v))
    )
      return;
    add(v);
    set(v);
    start(false);
    write("");
  }
  if (adding)
    return (
      <div className="newChoice" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          placeholder={prompt}
          aria-label={prompt}
          value={text}
          maxLength={48}
          onChange={(e) =>
            write(
              kind === "责任方式"
                ? e.target.value.replace(/[;；:：]/g, "")
                : e.target.value,
            )
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              start(false);
            }
          }}
        />
        <button
          type="button"
          title={"保存" + kind}
          disabled={!text.trim()}
          onClick={save}
        >
          <Check />
        </button>
        <button type="button" title="取消新增" onClick={() => start(false)}>
          <X />
        </button>
      </div>
    );
  return (
    <select
      aria-label={label || kind}
      disabled={disabled}
      value={value}
      onChange={(e) =>
        e.target.value === "__create__" ? start(true) : set(e.target.value)
      }
    >
      {placeholder && (!hintOnly || !value) && (
        <option value="" hidden={hintOnly} disabled={hintOnly}>
          {placeholder}
        </option>
      )}
      {value && !items.includes(value) && (
        <option hidden={kind === "语言"}>{value}</option>
      )}
      {items.map((v) => (
        <option key={v}>{v}</option>
      ))}
      <option value="__create__">
        {["类型", "责任方式"].includes(kind) ? "＋ 新增" : "＋ 新增" + kind}
      </option>
    </select>
  );
}

export function LanguageChoice(
  props: Omit<Parameters<typeof Choice>[0], "kind">,
) {
  return <Choice {...props} kind="语言" items={languageOptions(props.items)} />;
}
